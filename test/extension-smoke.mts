import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { chromium } from "playwright-core";

const executablePath = process.env.CHANNELCUE_CHROMIUM || chromium.executablePath();
if (!fs.existsSync(executablePath)) throw new Error("Cần Chromium hỗ trợ extension. Đặt CHANNELCUE_CHROMIUM tới chrome.exe.");
const root=fs.mkdtempSync(path.join(os.tmpdir(),"cc-extension-e2e-"));
const extension=path.resolve(import.meta.dirname,"../frontend/extension/dist");
let online=true;
const server=createServer((req,res)=>{
  res.setHeader("Content-Type","application/json");
  if(req.url==="/api/extension/info"){res.statusCode=online?200:503;res.end(JSON.stringify(online?{name:"ChannelCue",version:"test"}:{error:"offline fixture"}));return;}
  res.end(JSON.stringify({task:null}));
});
server.listen(0,"127.0.0.1"); await once(server,"listening");
const port=(server.address() as {port:number}).port;
let context;
try{
  context=await chromium.launchPersistentContext(root,{executablePath,headless:true,ignoreDefaultArgs:["--disable-extensions"],args:["--disable-extensions-except="+extension,"--load-extension="+extension]});
  const worker=context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker",{timeout:15000});
  assert.match(worker.url(),/^chrome-extension:/);
  await worker.evaluate(url=>chrome.storage.local.set({settings:{serverUrl:url,autoSyncOnNavigate:false}}),"http://127.0.0.1:"+port);
  const id=new URL(worker.url()).host;
  const page=await context.newPage();
  await page.goto("chrome-extension://"+id+"/options.html");
  const ping=()=>page.evaluate(()=>chrome.runtime.sendMessage({type:"PING_DASHBOARD"}));
  assert.equal((await page.evaluate(()=>chrome.runtime.sendMessage({type:"PING"}))).ok,true);
  assert.equal((await ping()).ok,true);
  online=false;
  const failed=await ping(); assert.equal(failed.ok,false);
  online=true;
  assert.equal((await ping()).ok,true);
  await page.goto("chrome-extension://"+id+"/popup.html");
  assert.match(await page.title(),/ChannelCue/i);
  console.log("Extension loaded in isolated Chromium; service worker, options, popup and offline/reconnect verified");
} finally {
  await context?.close(); server.closeAllConnections(); await new Promise<void>(resolve=>server.close(()=>resolve()));
  fs.rmSync(root,{recursive:true,force:true});
}
