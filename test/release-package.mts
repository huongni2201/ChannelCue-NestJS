import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
const root=path.resolve(import.meta.dirname,"..");
const stage=path.join(root,"desktop/stage/app");
const packed=path.join(root,"desktop/dist/win-unpacked/resources/app");
for(const dir of [stage,packed]){
  for(const file of ["dist/backend/server.js","dist/backend/backup-cli.js","dist/backend/modules/chat-hub/client/web-widget.js","backend/modules/video-studio/src/Root.tsx","backend/modules/social/comment-prompt.txt","frontend/build/index.html","node_modules/@nestjs/core/package.json","node_modules/ffmpeg-static/ffmpeg.exe"])assert.ok(fs.statSync(path.join(dir,file)).isFile(),file);
  for(const file of ["backend/modules/video-studio/props.json","data","backend/modules/chat-hub/data","backend/modules/video-studio/output","backend/modules/video-studio/products","backend/modules/video-studio/public",".env","dist/cue-home.png","dist/phase4-final-product.log"])assert.ok(!fs.existsSync(path.join(dir,file)),file+" must not be packaged");
  assert.deepEqual(fs.readdirSync(path.join(dir,"dist")).sort(),["backend","shared"]);
  for (const file of ["backend/modules/video-studio/tsconfig.json", "backend/modules/video-studio/src/index.ts", "backend/modules/video-studio/src/Reup.tsx"]) {
    assert.deepEqual(fs.readFileSync(path.join(dir, file)), fs.readFileSync(path.join(root, file)), file);
  }
  for (const pkg of ["class-variance-authority", "clsx", "tailwind-merge"]) {
    assert.ok(!fs.existsSync(path.join(dir, "node_modules", pkg)), pkg + " should only be bundled in the dashboard");
  }
  assert.deepEqual(fs.readFileSync(path.join(dir,"frontend/build/index.html")),fs.readFileSync(path.join(root,"frontend/build/index.html")));
  // Bộ cài đóng từ `dist/` có sẵn: so nội dung từng tệp để không phát hành backend hay migration cũ.
  for(const tree of ["backend/modules/video-studio/src","dist/backend","dist/shared","backend/migrations","backend/ops"]){
    for(const entry of fs.readdirSync(path.join(dir,tree),{recursive:true,withFileTypes:true})){
      if(!entry.isFile())continue;
      const rel=path.relative(dir,path.join(entry.parentPath,entry.name));
      if(rel.replaceAll("\\","/")==="dist/backend/modules/content-review/claude-cli.js"){
        assert.deepEqual(fs.readFileSync(path.join(dir,rel)),fs.readFileSync(path.join(root,"desktop/claude-stub.js")),"the Claude connector must not be packaged");
        continue;
      }
      assert.ok(fs.existsSync(path.join(root,rel))&&fs.readFileSync(path.join(root,rel)).equals(fs.readFileSync(path.join(dir,rel))),rel+" differs from the source build");
    }
  }
  for(const file of fs.readdirSync(path.join(root,"backend/migrations")).filter(f=>f.endsWith(".sql")))assert.ok(fs.existsSync(path.join(dir,"backend/migrations",file)),file+" missing from the package");
}
if(process.argv.includes("--unpacked")) {
  const exe=path.join(root,"desktop/dist/win-unpacked/ChannelCue.exe");
  const hash=createHash("sha256");for await(const chunk of fs.createReadStream(exe))hash.update(chunk);
  console.log(JSON.stringify({unpacked:exe,sha256:hash.digest("hex")},null,2));
  process.exit(0);
}
const version=JSON.parse(fs.readFileSync(path.join(root,"desktop/package.json"),"utf8")).version;
const installer=path.join(root,"desktop/dist","ChannelCue-Setup-"+version+".exe");
const stat=fs.statSync(installer);
assert.ok(stat.mtimeMs>=fs.statSync(path.join(packed,"frontend/build/index.html")).mtimeMs,"installer is older than packed dashboard");
const hash=createHash("sha256");for await(const chunk of fs.createReadStream(installer))hash.update(chunk);
console.log(JSON.stringify({installer,bytes:stat.size,sha256:hash.digest("hex")},null,2));
