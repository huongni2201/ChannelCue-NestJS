import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { parseEnv } from "node:util";
import { OLD_SCHEMA_MESSAGE, OLD_SCHEMA_SQL } from "./infrastructure/migrate.js";
import { assertNoMaintenance, maintenancePath, type MaintenanceAction } from "./infrastructure/maintenance-marker.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
export interface BackupLayout { database: string; social: string; chat: string; studio: string }
export function backupLayout(env = process.env): BackupLayout {
  const social = path.resolve(env.REVID_DATA_DIR || path.join(ROOT,"data"));
  return { database:path.resolve(env.CHANNELCUE_DB || path.join(social,"channelcue.db")), social,
    chat:path.resolve(env.CHAT_HUB_DATA || path.join(ROOT,"backend/modules/chat-hub/data")),
    studio:path.resolve(env.VIDEO_STUDIO_DATA || path.join(ROOT,"backend/modules/video-studio")) };
}
const inside = (parent: string, child: string) => {
  const rel = path.relative(parent, child);
  return !rel || (!rel.startsWith(".." + path.sep) && rel !== ".." && !path.isAbsolute(rel));
};
function physicalPath(value: string): string {
  const resolved = path.resolve(value);
  if (fs.existsSync(resolved)) return fs.realpathSync.native(resolved);
  const parent = path.dirname(resolved);
  return parent === resolved ? resolved : path.join(physicalPath(parent), path.basename(resolved));
}
const targets = (layout: BackupLayout) => [
  { name:"state.sqlite", target:layout.database },
  ...["media","profiles","lab","shots",".env"].map(name=>({name:"social/"+name,target:path.join(layout.social,name)})),
  {name:"chat",target:layout.chat},
  ...["output","products","store","preview","results","voices","schedule.json","key"].map(name=>({name:"studio/"+name,target:path.join(layout.studio,name)})),
];
type Entry = {path:string; bytes:number; sha256:string};
type Manifest = {format:1; createdAt:string; files:Entry[]; sections:string[]};
const manifestName = "manifest.json";
/** Chrome tự tạo lại các thư mục này; bỏ khỏi bản sao để nhanh và nhẹ. Hồ sơ đang dùng không bị đụng tới. */
const BROWSER_CACHE = new Set(["Cache","Code Cache","GPUCache","DawnGraphiteCache","DawnWebGPUCache","GrShaderCache","ShaderCache","GraphiteDawnCache","component_crx_cache","optimization_guide_model_store"]);
/** Chỉ tính ở gốc hồ sơ (`<hồ sơ>/X`) và trong hồ sơ con của Chrome (`<hồ sơ>/Default/X`): sâu hơn có thể là dữ liệu của trang web. */
const isBrowserCache = (profiles: string, source: string) => {
  const parts = path.relative(profiles, source).split(path.sep);
  return (parts.length === 2 || parts.length === 3) && BROWSER_CACHE.has(parts[parts.length - 1]);
};
const portable = (s:string) => s.split(path.sep).join("/");
function safeTree(root: string): string[] {
  const stat = fs.lstatSync(root);
  if (stat.isSymbolicLink()) throw new Error("Không hỗ trợ liên kết trong dữ liệu sao lưu");
  if (stat.isFile()) return [root];
  if (!stat.isDirectory()) throw new Error("Tệp dữ liệu không hợp lệ");
  return fs.readdirSync(root).sort().flatMap(name=>safeTree(path.join(root,name)));
}
async function record(root:string, files:string[]): Promise<Entry[]> {
  const entries:Entry[]=[];
  for(const file of files) {
    const hash=createHash("sha256");
    let bytes=0;
    for await(const chunk of fs.createReadStream(file)){hash.update(chunk); bytes+=chunk.length;}
    entries.push({path:portable(path.relative(root,file)),bytes,sha256:hash.digest("hex")});
  }
  return entries.sort((a,b)=>a.path.localeCompare(b.path));
}
function checkLayout(layout: BackupLayout, archive: string) {
  const resolved = physicalPath(archive);
  for (const root of [layout.social,layout.chat,layout.studio,layout.database]) {
    if (inside(physicalPath(root),resolved) || inside(resolved,physicalPath(root))) throw new Error("Chọn thư mục sao lưu nằm ngoài các thư mục dữ liệu.");
  }
  const entries=targets(layout);
  for (let i=0;i<entries.length;i++) for(let j=i+1;j<entries.length;j++)
    if(inside(physicalPath(entries[i].target),physicalPath(entries[j].target))||inside(physicalPath(entries[j].target),physicalPath(entries[i].target))) throw new Error("Đường dẫn dữ liệu bị chồng lấn.");
}
function integrity(file:string) {
  const db=new DatabaseSync(file,{readOnly:true});
  try {
    if(db.prepare("PRAGMA integrity_check").get()?.integrity_check!=="ok") throw new Error("SQLite không toàn vẹn.");
    if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get()) throw new Error("Không phải database ChannelCue.");
    const version=Number(db.prepare("SELECT max(version) AS version FROM schema_migrations").get()?.version ?? 0);
    const maxVersion=Math.max(0,...fs.readdirSync(path.join(ROOT,"backend/migrations")).map(f=>Number(f.split("-")[0])||0));
    if(version>maxVersion) throw new Error("Bản sao dùng schema mới hơn phiên bản ứng dụng.");
  } finally {db.close();}
}
class RecoveryRequired extends Error {}

// SQLITE_CORRUPT (11) và SQLITE_NOTADB (26).
const isDamaged = (error: unknown) => [11, 26].includes(Number((error as { errcode?: number }).errcode) & 0xff);

async function maintenance<T>(layout:BackupLayout, kind:MaintenanceAction, action:(db:DatabaseSync|null, damaged:boolean)=>Promise<T>) {
  fs.mkdirSync(path.dirname(layout.database),{recursive:true});
  const marker=maintenancePath(layout.database);
  assertNoMaintenance(layout.database);
  fs.writeFileSync(marker,JSON.stringify({action:kind,pid:process.pid}),{flag:"wx",mode:0o600});
  let db:DatabaseSync|null=null;
  let damaged = false;
  let keepMarker = false;
  try {
    if(fs.existsSync(layout.database)){
      db=new DatabaseSync(layout.database);
      try {
        db.exec("PRAGMA busy_timeout=1000; PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=WAL");
        db.exec("BEGIN EXCLUSIVE; COMMIT");
      } catch(error) {
        // DB hỏng thì không khoá được; khôi phục vẫn phải chạy, tệp hỏng được giữ lại với hậu tố .cc-before.
        if (kind !== "restore" || !isDamaged(error)) throw error;
        db.close(); db = null; damaged = true;
      }
    }
    return await action(db, damaged);
  } catch(error) {
    keepMarker = error instanceof RecoveryRequired;
    throw error;
  } finally {try{db?.close();}catch{} if (!keepMarker) fs.rmSync(marker,{force:true});}
}
export async function createBackup(layout:BackupLayout, archive:string) {
  archive=path.resolve(archive); checkLayout(layout,archive);
  if(fs.existsSync(archive)) throw new Error("Thư mục sao lưu đã tồn tại.");
  fs.mkdirSync(archive,{recursive:false,mode:0o700});
  return maintenance(layout,"create",async db=>{
    if(!db) throw new Error("Không tìm thấy database.");
    db.prepare("VACUUM INTO ?").run(path.join(archive,"state.sqlite"));
    integrity(path.join(archive,"state.sqlite"));
    const sections=["state.sqlite"];
    for(const entry of targets(layout).slice(1)){
      if(!fs.existsSync(entry.target))continue;
      safeTree(entry.target);
      const dest=path.join(archive,entry.name);
      fs.mkdirSync(path.dirname(dest),{recursive:true});
      const filter = entry.name === "social/profiles" ? (source: string) => !isBrowserCache(entry.target, source) : undefined;
      fs.cpSync(entry.target,dest,{recursive:true,errorOnExist:true,force:false,filter});
      sections.push(entry.name);
    }
    const files=await record(archive,safeTree(archive));
    const manifest:Manifest={format:1,createdAt:new Date().toISOString(),files,sections};
    fs.writeFileSync(path.join(archive,manifestName),JSON.stringify(manifest,null,2),{mode:0o600,flag:"wx"});
    return manifest;
  });
}
export async function verifyBackup(layout:BackupLayout,archive:string):Promise<Manifest> {
  checkLayout(layout,archive);
  const manifest=JSON.parse(fs.readFileSync(path.join(archive,manifestName),"utf8")) as Manifest;
  const allowed=new Set(targets(layout).map(x=>x.name));
  if(manifest.format!==1 || !Array.isArray(manifest.sections)||!manifest.sections.includes("state.sqlite") ||
     manifest.sections.some(x=>!allowed.has(x)) || new Set(manifest.sections).size!==manifest.sections.length || !Array.isArray(manifest.files)) throw new Error("Manifest không hợp lệ.");
  for(const section of manifest.sections) if(!fs.existsSync(path.join(archive,section))) throw new Error("Thiếu phần dữ liệu sao lưu.");
  const actual=await record(archive,safeTree(archive).filter(f=>path.relative(archive,f)!==manifestName));
  if(actual.some(f=>!manifest.sections.some(s=>f.path===s||f.path.startsWith(s+"/")))||JSON.stringify(actual)!==JSON.stringify(manifest.files)) throw new Error("Bản sao bị thiếu, thay đổi hoặc sai mã kiểm tra.");
  integrity(path.join(archive,"state.sqlite"));
  // Chỉ chặn khi kiểm/khôi phục: vẫn phải sao lưu được dữ liệu cũ.
  const db=new DatabaseSync(path.join(archive,"state.sqlite"),{readOnly:true});
  try { if(db.prepare(OLD_SCHEMA_SQL).get()) throw new Error(OLD_SCHEMA_MESSAGE); } finally {db.close();}
  return manifest;
}
function checkEnvironmentPaths(layout: BackupLayout, archive: string) {
  const currentFile = path.join(layout.social, ".env");
  const backupFile = path.join(archive, "social", ".env");
  const read = (file: string) => fs.existsSync(file) ? parseEnv(fs.readFileSync(file, "utf8")) : {};
  const current = read(currentFile);
  const restored = read(backupFile);
  for (const key of ["CHANNELCUE_DB","REVID_DATA_DIR","CHAT_HUB_DATA","VIDEO_STUDIO_DATA","CHANNELCUE_DATA_DIR","ERP_DASHBOARD_DIR","LOG_DIR"]) {
    if ((current[key] ?? "") !== (restored[key] ?? "")) {
      throw new Error(`Bản sao và máy đích có đường dẫn ${key} khác nhau. Cần giữ cấu hình đường dẫn trước khi khôi phục.`);
    }
  }
}

export async function restoreBackup(layout:BackupLayout,archive:string) {
  archive=path.resolve(archive);
  const manifest=await verifyBackup(layout,archive);
  checkEnvironmentPaths(layout,archive);
  return maintenance(layout,"restore",async (db,damaged)=>{
    checkEnvironmentPaths(layout,archive);
    // Checkpoint and release the database handle before moving it on Windows.
    db?.exec("PRAGMA wal_checkpoint(TRUNCATE)"); db?.close();
    const sidecars = ["-wal","-shm"].map(end=>({name:end,target:layout.database+end}));
    if (!damaged && sidecars.some(x=>fs.existsSync(x.target))) throw new Error("Tệp SQLite phụ còn tồn tại. Cần đóng mọi tiến trình trước khi khôi phục.");
    const suffix=".cc-before-"+randomUUID();
    const changes: {target:string; old:string; staged:string; moved:boolean; installed:boolean}[]=[];
    try {
      for(const {name,target} of [...targets(layout), ...(damaged ? sidecars : [])]){
        fs.mkdirSync(path.dirname(target),{recursive:true});
        const entry={target,old:target+suffix,staged:target+".cc-new-"+randomUUID(),moved:false,installed:false};
        changes.push(entry);
        if(manifest.sections.includes(name)) {
          fs.cpSync(path.join(archive,name),entry.staged,{recursive:true,errorOnExist:true,force:false});
          const copied = (await record(entry.staged, safeTree(entry.staged))).map(file => ({
            ...file, path: file.path ? name + "/" + file.path : name,
          }));
          const expected = manifest.files.filter(file => file.path === name || file.path.startsWith(name + "/"));
          if (JSON.stringify(copied) !== JSON.stringify(expected)) throw new Error("Dữ liệu sao lưu thay đổi trong khi chuẩn bị khôi phục.");
          if (name === "state.sqlite") integrity(entry.staged);
        }
      }
      for(const entry of changes){
        if(fs.existsSync(entry.target)){fs.renameSync(entry.target,entry.old);entry.moved=true;}
        if(fs.existsSync(entry.staged)){fs.renameSync(entry.staged,entry.target);entry.installed=true;}
      }
      return { restored:changes.length, previous:changes.filter(e=>e.moved).map(e=>e.old) };
    } catch(error){
      const failures: unknown[] = [];
      for(const entry of changes.reverse()){
        try {
          if(entry.installed) fs.renameSync(entry.target,entry.staged);
          if(entry.moved) fs.renameSync(entry.old,entry.target);
        } catch(rollbackError) { failures.push(rollbackError); }
      }
      if (failures.length) throw new RecoveryRequired("Khôi phục bị gián đoạn; giữ marker .maintenance và các bản .cc-before để phục hồi thủ công.");
      throw error;
    }
  });
}
