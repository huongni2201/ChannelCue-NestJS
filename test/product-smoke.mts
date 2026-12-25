import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({channel:"chrome",headless:true});
try {
  const page = await browser.newPage({viewport:{width:1366,height:800}});
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  let rates: unknown[] = [];
  const sheetCalls: string[] = [];
  let stage = "new", note = "", budget = {tokens:100,api_calls:0,browser_tasks:0};
  await page.route("**/*", async route => {
    const req=route.request(), url=new URL(req.url());
    if(req.resourceType()==="document") return route.fulfill({path:"frontend/build/index.html",contentType:"text/html"});
    if(url.pathname==="/chat-hub/api/customers/crm"){ const data=req.postDataJSON(); stage=data.stage; note=data.note; return route.fulfill({json:{ok:true}}); }
    if(url.pathname==="/chat-hub/api/customers"){ const filter=url.searchParams.get("stage"); const rows=filter&&filter!==stage?[]:[{key:"zalo:x",name:"Khách mẫu",channel:"zalo",stage,crmNote:note,memory:{},tags:[],updatedAt:Date.now(),hasConversation:true}]; return route.fulfill({json:{total:rows.length,customers:rows,counts:{new:stage==="new"?1:0,qualified:0,proposal:stage==="proposal"?1:0,won:0,lost:0}}}); }
    if(url.pathname==="/api/ai-usage/rates"){rates=req.postDataJSON(); return route.fulfill({json:{rates}});}
    if(url.pathname==="/api/ai-usage/budget"){budget=req.postDataJSON();return route.fulfill({json:{budget}});}
    if(url.pathname==="/chat-hub/api/erp/sheet"){ const data=req.postDataJSON(); if(data.link?.includes("thieu-cot")) return route.fulfill({status:400,json:{error:"Không tìm thấy cột giá bán. Tiêu đề đang thấy: Mã, Tên"}}); sheetCalls.push(data.untrackKey?"forget":data.preview?"preview":"save"); return route.fulfill({json:{count:2,columns:{"Tên":"Tên","Giá bán":"Đơn giá"},skipped:1,invalidCells:["Quần: “Liên hệ”"],missingPrices:0,title:["Tên","Đơn giá"],sample:[["Áo","100000"],["Quần","Liên hệ"]]}}); }
    const json=url.pathname==="/chat-hub/api/erp/count"?{sheets:[{link:"https://docs.google.com/spreadsheets/d/mau",kind:"products",error:"Google trả HTTP 403",lastSyncAt:Date.UTC(2026,11,1),stale:true,warning:true,skipped:2}],standaloneSheets:[{key:"rieng#0",lastSyncAt:0,error:"",stale:true,warning:false}]}:url.pathname==="/api/state"?{accounts:[{id:"fb",label:"Page mẫu",platform:"facebook",health:{status:"checkpoint",note:"Cần xác minh"}}],jobs:[],settings:{},platforms:[],stats:{},bridge:{queued:0},logs:[],posts:[]}:
      url.pathname==="/api/alerts/status"?{apps:{social:{ok:true},"video-studio":{ok:false}}}:
      url.pathname==="/api/ai-usage"?{totals:[{source:"chat-hub",provider:"RevidAPI",model:"demo",unit:"tokens",quantity:150,events:1}],daily:[],dailyBudget:budget,rates,today:{tokens:150,api_calls:1,browser_tasks:0},agent:{today:{credits:1},limits:{creditsPerDay:300}}}:
      url.pathname==="/chat-hub/api/status"?{config:{zalo:{},zaloOA:{},telegram:{},facebook:{},businessProfile:{name:"Gỗ",industry:"Nội thất",searchKeywords:["bàn"],competitors:[],products:"Bàn mẫu"}},channels:{zalo:"chưa nối"},documents:[]}:
      url.pathname==="/api/inbox"?{items:[],accounts:[]}:
      url.pathname==="/api/customer-care"?{mode:"review",pending:0}:
      {};
    return route.fulfill({json});
  });
  await page.goto("http://localhost/inbox/customers");
  await page.getByText("Khách mẫu",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Khách mới",exact:true}).click();
  const dialog=page.getByRole("dialog");
  await dialog.getByLabel("Giai đoạn").selectOption("proposal");
  await dialog.getByLabel("Ghi chú bán hàng").fill("Đã gửi báo giá");
  await dialog.getByRole("button",{name:"Lưu",exact:true}).click();
  await dialog.waitFor({state:"hidden"});
  await page.getByText("Đã gửi báo giá",{exact:true}).waitFor();
  assert.equal(stage,"proposal");
  await page.goto("http://localhost/today/alerts");
  await page.getByText("Cần xác minh",{exact:true}).waitFor();
  await page.getByText("AI đạt ngưỡng cảnh báo",{exact:true}).waitFor();
  await page.getByText("Module video-studio",{exact:true}).waitFor();
  await page.goto("http://localhost/ai/usage");
  await page.getByLabel("Token được báo cáo",{exact:true}).fill("200");
  await page.getByRole("button",{name:"Lưu ngưỡng"}).click();
  await page.getByText("Đã lưu ngưỡng cảnh báo").waitFor();
  assert.equal(budget.tokens,200);
  await page.getByLabel("Đơn vị tính RevidAPI demo").selectOption("tokens");
  await page.getByLabel("Đơn giá VND RevidAPI demo").fill("1000");
  await page.getByRole("button",{name:"Lưu đơn giá"}).click();
  await page.getByText("Đã lưu đơn giá").waitFor();
  await page.getByText("150 ₫",{exact:true}).waitFor();
  await page.goto("http://localhost/ai/brand");
  await page.locator("fieldset textarea").nth(2).waitFor();
  assert.equal(await page.locator("fieldset textarea").nth(2).inputValue(),"Bàn mẫu");
  await page.goto("http://localhost/inbox/documents");
  await page.getByText("Lỗi gần nhất: Google trả HTTP 403").waitFor();
  await page.getByText("Bỏ qua 2 dòng",{exact:false}).waitFor();
  page.once("dialog",d=>void d.accept());
  await page.getByRole("button",{name:"Bỏ theo dõi"}).click();
  await page.getByText("Đã bỏ theo dõi").waitFor();
  assert.deepEqual(sheetCalls.splice(0),["forget"]);
  const link=page.getByLabel("Google Sheet (đã chia sẻ “Bất kỳ ai có đường liên kết”)");
  await link.fill("https://docs.google.com/spreadsheets/d/thieu-cot");
  await page.getByRole("button",{name:"Xem trước"}).click();
  await page.getByRole("alert").filter({hasText:"cột giá bán"}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Nối và nhập"}).count(),0);
  await link.fill("https://docs.google.com/spreadsheets/d/du-cot");
  await page.getByRole("button",{name:"Xem trước"}).click();
  await page.getByText("1 ô số không đọc được: Quần: “Liên hệ”").waitFor();
  await page.getByRole("cell",{name:"100000"}).waitFor();
  await page.setViewportSize({width:390,height:800});
  assert.equal(await page.evaluate(()=>document.body.scrollWidth),390);
  await page.getByRole("button",{name:"Nối và nhập"}).click();
  await page.getByText("Đã nhập 2 dòng",{exact:false}).waitFor();
  assert.deepEqual(sheetCalls,["preview","save"]);
  await page.goto("http://localhost/today/alerts");
  await page.getByText("Google Sheet không đồng bộ được",{exact:true}).waitFor();
  await page.getByText("Cần xác minh",{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.body.scrollWidth),390);
  assert.deepEqual(errors,[]);
  console.log("Passed CRM stage update, alert center, AI budget, shared profile, Sheet preview and mobile layout");
} finally { await browser.close(); }
