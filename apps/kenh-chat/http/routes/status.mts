import { publicConfig } from "../../config.mjs";
import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

export function registerStatusRoutes(router: Router, svc: Pick<AppServices, "PORT" | "config" | "journal" | "knowledgeBase" | "inbox" | "replyEngine" | "ZALO_ACCOUNT_IDS" | "zaloAccounts" | "zaloPersonal" | "zaloOA" | "facebookPage" | "telegram" | "staffUrls" | "listPostChannels" | "tunnel" | "domainSetup">) {
  const { PORT, config, journal, knowledgeBase, inbox, replyEngine, ZALO_ACCOUNT_IDS, zaloAccounts, zaloPersonal, zaloOA, facebookPage, telegram, staffUrls, listPostChannels, tunnel, domainSetup } = svc;
  router.add("*", "/api/trang-thai", "any-session", async (ctx) => {
    const session = ctx.session!;
    const staffId = session.vai === "nv" ? session.id : null;
if (staffId) {
return ctx.json(200, { toi: session, chuaDoc: await inbox.totalUnread(staffId), nhanVien: (config.get().nhanVien || []).map(({ id, ten: name }) => ({ id, ten: name })), the: config.get().the, mau: config.get().mau,
kenh: { zalo: zaloPersonal.status, zalo2: zaloAccounts.zalo2.status, zalo3: zaloAccounts.zalo3.status, zaloOA: zaloOA.status, facebook: facebookPage.status, telegram: telegram.status } });
}
    return ctx.json(200, {
      cauHinh: publicConfig(config.get()),
      kenh: { zalo: zaloPersonal.status, zalo2: zaloAccounts.zalo2.status, zalo3: zaloAccounts.zalo3.status, zaloOA: zaloOA.status, facebook: facebookPage.status, telegram: telegram.status },
      kenhDang: listPostChannels(),
      loiOA: zaloOA.loi || "", loiGoi: replyEngine.loiGoi || "",
      qr: zaloPersonal.qr, qrTk: Object.fromEntries(ZALO_ACCOUNT_IDS.map((k) => [k, zaloAccounts[k].qr])), taiLieu: await knowledgeBase.list(), chuaDoc: await inbox.totalUnread(),
      webhook: { goc: tunnel.origin, loi: tunnel.error || "", facebook: "/webhook/facebook", zaloOA: "/webhook/zalo-oa", woocommerce: "/webhook/woocommerce" },
      tenMien: { dangChay: domainSetup.job.dangChay, ten: config.get().tenMien || "", tuDat: domainSetup.canAutoInstall(), cong: PORT },
      toi: session, diaChiNhanVien: staffUrls(),
    });
  });
  router.add("*", "/api/nhat-ky", "owner-only", async (ctx) => {
return ctx.json(200, await journal.recent(100));
  });
  router.add("*", "/api/thong-ke", "owner-only", async (ctx) => {
    const { url } = ctx;
return ctx.json(200, await inbox.getStats(Math.min(90, Math.max(1, Number(url.searchParams.get("ngay")) || 7))));
  });
}
