import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createBackup, restoreBackup, verifyBackup, type BackupLayout } from "../dist/backend/backup.js";
import { compactPosts } from "../dist/backend/modules/social/social/posts.js";

test("backup preserves SQLite, config and media, detects tampering, restores with rollback", async () => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"cc-sao lưu-"));
  const layout:BackupLayout={social:path.join(root,"social"),chat:path.join(root,"chat"),studio:path.join(root,"studio"),database:path.join(root,"social","db.sqlite")};
  const archive=path.join(root,"snapshot");
  try{
    for(const dir of [layout.social,layout.chat,path.join(layout.social,"media"),path.join(layout.studio,"products")])fs.mkdirSync(dir,{recursive:true});
    let db=new DatabaseSync(layout.database);
    db.exec("CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY); INSERT INTO schema_migrations VALUES(1); CREATE TABLE marker(value TEXT); INSERT INTO marker VALUES('saved')");
    db.close();
    fs.writeFileSync(path.join(layout.chat,"cau-hinh.json"),'{"example":"fake"}');
    fs.writeFileSync(path.join(layout.social,"media","ảnh.txt"),"image");
    fs.writeFileSync(path.join(layout.studio,"products","demo.txt"),"product");
    await createBackup(layout,archive);
    const manifest=await verifyBackup(layout,archive);
    assert.ok(manifest.files.some(x=>x.path==="social/media/ảnh.txt"));
    fs.writeFileSync(path.join(layout.chat,"cau-hinh.json"),'{"example":"modified"}');
    db=new DatabaseSync(layout.database);
    db.exec("UPDATE marker SET value='changed'");db.close();
    fs.writeFileSync(path.join(archive,"chat","cau-hinh.json"),"tampered");
    await assert.rejects(restoreBackup(layout,archive),/thay đổi/);
    assert.match(fs.readFileSync(path.join(layout.chat,"cau-hinh.json"),"utf8"),/modified/);
    fs.writeFileSync(path.join(archive,"chat","cau-hinh.json"),'{"example":"fake"}');
    const restored=await restoreBackup(layout,archive);
    assert.ok(restored.previous.length>=3);
    assert.equal(fs.readFileSync(path.join(layout.chat,"cau-hinh.json"),"utf8"),'{"example":"fake"}');
    db=new DatabaseSync(layout.database);
    assert.equal(db.prepare("SELECT value FROM marker").get()?.value,"saved");db.close();
    assert.equal(fs.readFileSync(path.join(layout.social,"media","ảnh.txt"),"utf8"),"image");
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});

test("dashboard compact removes the payload from each attachment, leaving full data untouched", () => {
  const dataUrl="data:image/png;base64,"+"a".repeat(2_000_000);
  const posts=[{id:"p",status:"draft",media:[{name:"x",type:"image/png",dataUrl}]}];
  const compact=compactPosts(posts);
  assert.equal(posts[0].media[0].dataUrl,dataUrl);
  assert.deepEqual(compact[0].media,[{name:"x",type:"image/png"}]);
  const before=Buffer.byteLength(JSON.stringify(posts)),after=Buffer.byteLength(JSON.stringify(compact));
  assert.ok(after<before/1000);
  console.log("Dashboard media fixture bytes",before,after);
});

test("backup refuses while SQLite is locked by an active connection", async () => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"cc-backup-lock-"));
  const layout={database:path.join(root,"live","db.sqlite"),social:path.join(root,"live"),chat:path.join(root,"chat"),studio:path.join(root,"studio")};
  fs.mkdirSync(layout.social);
  const db=new DatabaseSync(layout.database);
  try{
    db.exec("PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=WAL; CREATE TABLE schema_migrations(version INTEGER); INSERT INTO schema_migrations VALUES(1);");
    db.exec("BEGIN EXCLUSIVE");
    await assert.rejects(createBackup(layout,path.join(root,"snapshot")),/locked|busy/i);
    assert.equal(fs.existsSync(path.join(root,"snapshot","manifest.json")),false);
    assert.equal(fs.existsSync(layout.database+".maintenance"),false);
    db.exec("ROLLBACK");
  } finally {db.close();fs.rmSync(root,{recursive:true,force:true});}
});

test("restore refuses an archive that changes the local env data paths", async () => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"cc-backup-env-"));
  const make=(name:string)=>({database:path.join(root,name,"db.sqlite"),social:path.join(root,name),chat:path.join(root,name,"chat"),studio:path.join(root,name,"studio")});
  const source=make("source"), target=make("target");
  try {
    for (const layout of [source,target]) {
      fs.mkdirSync(layout.social,{recursive:true});
      const db=new DatabaseSync(layout.database);
      db.exec("CREATE TABLE schema_migrations(version INTEGER); INSERT INTO schema_migrations VALUES(1); CREATE TABLE marker(value TEXT); INSERT INTO marker VALUES('original')");
      db.close();
      fs.writeFileSync(path.join(layout.social,".env"),`CHANNELCUE_DB="${layout.database}"`);
    }
    const archive=path.join(root,"snapshot");
    await createBackup(source,archive);
    await assert.rejects(restoreBackup(target,archive),/CHANNELCUE_DB/);
    assert.equal(fs.readFileSync(path.join(target.social,".env"),"utf8"),`CHANNELCUE_DB="${target.database}"`);
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});
