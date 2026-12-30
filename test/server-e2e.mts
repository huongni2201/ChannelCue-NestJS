import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { withTestDb } from "./helpers/db.mts";
import { startMainServer } from "./helpers/main-server.mts";
import { query } from "../dist/backend/infrastructure/db.js";

test("real server E2E: compact dashboard, full draft attachment and CRM write", withTestDb(async () => {
  const png="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+v3ioAAAAASUVORK5CYII=";
  const post={id:"post-demo",status:"draft",kind:"post",format:"photo",content:"Bài nháp kiểm thử",media:[{name:"fixture.png",type:"image/png",dataUrl:png}],targets:[],scheduledAt:null};
  const { openStore } = await import("../dist/backend/infrastructure/state-store.js");
  await openStore({posts:[post]});
  await query("INSERT INTO conversations(key,channel,contact_id,name,kind,updated_at) VALUES($1,$2,$3,$4,$5,$6)",["zalo:fixture","zalo","fixture","Khách E2E","ca_nhan",Date.now()]);
  const server=await startMainServer();
  const browser=await chromium.launch({channel:"chrome",headless:true});
  try {
    const full=await (await fetch(server.base+"/api/state")).json();
    const compact=await (await fetch(server.base+"/api/state?compact=1")).json();
    const {url}=full.posts[0].media[0];   // bài cũ còn base64 được chuyển ra tệp lúc khởi động
    assert.match(url,/^\/media\/post-[0-9a-f]{32}\.png$/);
    assert.equal(full.posts[0].media[0].dataUrl,"");
    assert.equal(compact.posts[0].media[0].dataUrl,undefined);
    const page=await browser.newPage({viewport:{width:1366,height:800}});
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",route => new URL(route.request().url()).origin===server.base || route.request().url().startsWith("data:") ? route.continue() : route.abort());
    await page.goto(server.base+"/post/calendar");
    // Lượt hỏi sau không có gì mới: máy chủ chỉ báo không đổi, bài vẫn hiện.
    await page.waitForResponse(async r=>r.url().includes("/api/state?compact=1&version=") && (await r.json()).unchanged===true,{timeout:20000});
    await page.getByText("Bài nháp kiểm thử",{exact:true}).click();
    await page.getByAltText("fixture.png").first().waitFor();
    assert.equal(await page.getByAltText("fixture.png").first().getAttribute("src"),url);
    await page.waitForFunction(()=>(document.querySelector('img[alt="fixture.png"]') as HTMLImageElement|null)?.naturalWidth! > 0);
    await page.goto(server.base+"/inbox/customers");
    await page.getByText("Khách E2E",{exact:true}).waitFor();
    await page.getByRole("button",{name:"Khách mới",exact:true}).click();
    const dialog=page.getByRole("dialog");
    await dialog.getByLabel("Giai đoạn").selectOption("qualified");
    await dialog.getByLabel("Ghi chú bán hàng").fill("Tư vấn E2E");
    await dialog.getByRole("button",{name:"Lưu",exact:true}).click();
    await dialog.waitFor({state:"hidden"});
    await page.reload();
    await page.getByText("Tư vấn E2E",{exact:true}).waitFor();
    await page.getByText("Khách E2E",{exact:true}).click();
    await page.waitForURL("**/inbox/chat");
    assert.deepEqual(errors,[]);
  } finally {await browser.close();await server.close();}
}));
