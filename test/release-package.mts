import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
const root=path.resolve(import.meta.dirname,"..");
const stage=path.join(root,"desktop/stage/app");
const packed=path.join(root,"desktop/dist/win-unpacked/resources/app");
for(const dir of [stage,packed]){
  for(const file of ["dist/backend/server.js","dist/backend/backup-cli.js","dist/backend/modules/chat-hub/client/web-widget.js","backend/migrations/006-crm-ai-usage.sql","backend/modules/video-studio/src/Root.tsx","backend/modules/video-studio/props.json","backend/modules/social/comment-prompt.txt","frontend/build/index.html","frontend/assets/channelcue-extension.zip","node_modules/@nestjs/core/package.json","node_modules/ffmpeg-static/ffmpeg.exe"])assert.ok(fs.statSync(path.join(dir,file)).isFile(),file);
  for(const file of ["data","backend/modules/chat-hub/data","backend/modules/video-studio/output","backend/modules/video-studio/products","backend/modules/video-studio/public",".env","dist/cue-home.png","dist/phase4-final-product.log"])assert.ok(!fs.existsSync(path.join(dir,file)),file+" must not be packaged");
  assert.deepEqual(fs.readdirSync(path.join(dir,"dist")).sort(),["backend","shared"]);
  const props=JSON.parse(fs.readFileSync(path.join(dir,"backend/modules/video-studio/props.json"),"utf8"));
  assert.deepEqual(props.canh,[{loi:"",nguon:"nen",hinh:"",giay:1}]);
  assert.deepEqual(fs.readFileSync(path.join(dir,"frontend/assets/channelcue-extension.zip")),fs.readFileSync(path.join(root,"frontend/assets/channelcue-extension.zip")));
  assert.deepEqual(fs.readFileSync(path.join(dir,"frontend/build/index.html")),fs.readFileSync(path.join(root,"frontend/build/index.html")));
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
