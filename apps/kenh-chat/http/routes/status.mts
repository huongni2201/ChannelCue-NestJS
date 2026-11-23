import { publicConfig } from "../../config.mjs";
import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

export function registerStatusRoutes(router: Router, svc: AppServices) {
  const { CONG, config, nhatKy, kho, hopThu, boNao, ZALO_TK, ZALO, zalo, zaloOA, fanpage, telegram, diaChiNhanVien, dsKenhDang, tunnel, domainSetup } = svc;
  router.add("*", "/api/trang-thai", "any-session", async (ctx) => {
    const toi = ctx.session!;
    const nvId = toi.vai === "nv" ? toi.id : null;
if (nvId) {
return ctx.json(200, { toi, chuaDoc: await hopThu.totalUnread(nvId), nhanVien: (config.get().nhanVien || []).map(({ id, ten }) => ({ id, ten })), the: config.get().the, mau: config.get().mau,
kenh: { zalo: zalo.status, zalo2: ZALO.zalo2.status, zalo3: ZALO.zalo3.status, zaloOA: zaloOA.status, facebook: fanpage.status, telegram: telegram.status } });
}
    return ctx.json(200, {
      cauHinh: publicConfig(config.get()),
      kenh: { zalo: zalo.status, zalo2: ZALO.zalo2.status, zalo3: ZALO.zalo3.status, zaloOA: zaloOA.status, facebook: fanpage.status, telegram: telegram.status },
      kenhDang: dsKenhDang(),
      loiOA: zaloOA.loi || "", loiGoi: boNao.loiGoi || "",
      qr: zalo.qr, qrTk: Object.fromEntries(ZALO_TK.map((k) => [k, ZALO[k].qr])), taiLieu: await kho.danhSach(), chuaDoc: await hopThu.totalUnread(),
      webhook: { goc: tunnel.origin, loi: tunnel.error || "", facebook: "/webhook/facebook", zaloOA: "/webhook/zalo-oa", woocommerce: "/webhook/woocommerce" },
      tenMien: { dangChay: domainSetup.job.dangChay, ten: config.get().tenMien || "", tuDat: domainSetup.canAutoInstall(), cong: CONG },
      toi, diaChiNhanVien: diaChiNhanVien(),
    });
  });
  router.add("*", "/api/nhat-ky", "owner-only", async (ctx) => {
return ctx.json(200, await nhatKy.gan(100));
  });
  router.add("*", "/api/thong-ke", "owner-only", async (ctx) => {
    const { url } = ctx;
return ctx.json(200, await hopThu.thongKe(Math.min(90, Math.max(1, Number(url.searchParams.get("ngay")) || 7))));
  });
}
