import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { chromium } from "playwright-core";

const root=fs.mkdtempSync(path.join(os.tmpdir(),"cc electron kiểm thử-"));
const freePort=()=>new Promise<number>(resolve=>{const socket=net.createServer();socket.listen(0,"127.0.0.1",()=>{const {port}=socket.address() as net.AddressInfo;socket.close(()=>resolve(port));});});
const port=await freePort(), debug=await freePort(), inspector=await freePort();
const data=path.join(root,"data có dấu");
const env={...process.env,PORT:String(port),CHANNELCUE_DATA_DIR:data,CHANNELCUE_DB:path.join(data,"channelcue.db"),CHANNELCUE_USER_DATA_DIR:path.join(root,"profile"),KHONG_DUONG_HAM:"1"};
for(const key of ["GEMINI_API_KEY","REVIDAPI_KEY","BUFFER_API_KEY","TU_VAN_HANH","TU_VAN_HANH_DEMO","ELECTRON_RUN_AS_NODE"])delete env[key];
const base="http://127.0.0.1:"+port;
const exe=process.env.CHANNELCUE_DESKTOP_EXE || path.resolve(import.meta.dirname,"../desktop/dist/win-unpacked/ChannelCue.exe");
const wait=async<T>(fn:()=>Promise<T|undefined>,label:string)=>{
  const end=Date.now()+60000;
  while(Date.now()<end){try{const result=await fn();if(result!==undefined)return result;}catch{}await new Promise(r=>setTimeout(r,200));}
  throw new Error("Timeout: "+label);
};
let current:ChildProcess|undefined;
const dev=process.env.CHANNELCUE_DESKTOP_DEV==="1";
const node=dev?process.execPath:path.join(path.dirname(exe),"resources","node","node.exe");
const cli=dev?path.resolve(import.meta.dirname,"../dist/backend/backup-cli.js"):path.join(path.dirname(exe),"resources","app","dist","backend","backup-cli.js");
const archive=path.join(root,"archive");
const cliEnv={...env,REVID_DATA_DIR:data,KENH_DATA:path.join(data,"chat-hub"),VIDEO_STUDIO_DATA:path.join(data,"video-studio")};
const backup=(action:string)=>execFileSync(node,[cli,action,archive],{env:cliEnv,encoding:"utf8",windowsHide:true});
async function quitElectron(){
  const rows=await (await fetch("http://127.0.0.1:"+inspector+"/json/list")).json();
  const ws=new WebSocket(rows[0].webSocketDebuggerUrl);
  await new Promise<void>((resolve,reject)=>{ws.addEventListener("open",()=>resolve(),{once:true});ws.addEventListener("error",reject,{once:true});});
  ws.send(JSON.stringify({id:1,method:"Runtime.evaluate",params:{expression:"process.mainModule.require('electron').app.quit()"}}));
  await new Promise<void>(resolve=>{ws.addEventListener("message",()=>resolve(),{once:true});setTimeout(resolve,2000);});
  ws.close();
}
try{
  for(let pass=0;pass<3;pass++){
    const args=["--inspect="+inspector,"--remote-debugging-port="+debug,...(process.env.CHANNELCUE_DESKTOP_DEV==="1"?[path.resolve(import.meta.dirname,"../desktop")]:[])];
    current=spawn(exe,args,{env,windowsHide:true,stdio:"ignore"});
    const proc=current;
    await wait(async()=>{const r=await fetch(base+"/api/health",{signal:AbortSignal.timeout(1000)});return r.ok?true:undefined;},"backend health");
    const browser=await chromium.connectOverCDP("http://127.0.0.1:"+debug,{timeout:20000});
    const page=await wait(async()=>browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().startsWith(base)),"window");
    await page.getByRole("heading",{name:"Tổng quan"}).waitFor({timeout:20000});
    const settings=(await(await fetch(base+"/api/state")).json()).settings;
    if(pass===0)assert.equal((await fetch(base+"/api/settings",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({maxLogs:123})})).status,200);
    else { assert.equal(settings.maxLogs,123); if(pass===1) assert.equal((await fetch(base+"/api/settings",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({maxLogs:456})})).status,200); }
    await quitElectron();
    await wait(async()=>proc.exitCode!==null?true:undefined,"desktop quit");
    await browser.close().catch(()=>{});
    current=undefined;
    await wait(async()=>{try{await fetch(base+"/api/health",{signal:AbortSignal.timeout(200)});return undefined;}catch{return true;}},"backend quit");
    if(pass===0){backup("create");backup("verify");}
    if(pass===1)backup("restore");
  }
  assert.ok(fs.existsSync(path.join(data,"channelcue.db")));
  console.log("Electron displayed dashboard, persisted settings, restored backup and stopped its backend");
} finally {
  if(current && current.exitCode===null){try{await quitElectron();}catch{} current.kill();}
  fs.rmSync(root,{recursive:true,force:true});
}
