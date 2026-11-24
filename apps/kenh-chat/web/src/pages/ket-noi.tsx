import { useEffect, useRef, useState, type ReactNode } from "react";
import { useApp } from "@/app-context";
import { goi } from "@/lib/api";
import { laHamTam } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge, TrangThaiKenh } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/input";
import { bao } from "@/components/ui/toast";

const Tieu = ({ mau, logo, ten, nhan, beta, trangThai }: { mau: string; logo: string; ten: string; nhan: string[]; beta?: boolean; trangThai?: ReactNode }) => (
  <div className="mb-2.5 flex items-center gap-3">
    <div className="grid size-[42px] shrink-0 place-items-center rounded-[11px] text-[15px] font-extrabold text-white" style={{ background: mau }} aria-hidden>{logo}</div>
    <div>
      <h2 className="text-base font-semibold">{ten}</h2>
      <div className="mt-[3px] flex flex-wrap gap-[5px]">
        {nhan.map((n) => <span key={n} className="rounded-full border bg-background px-[7px] text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{n}</span>)}
        {beta && <Badge variant="beta" className="px-[7px] py-px text-[10px] font-bold uppercase tracking-wide">Beta</Badge>}
      </div>
    </div>
    <div className="ml-auto">{trangThai}</div>
  </div>
);
const Mo = ({ children, className }: { children: ReactNode; className?: string }) => <p className={"text-[13px] text-muted-foreground " + (className ?? "")}>{children}</p>;
const theCard = "p-[18px] hover:border-[#e9cdb4] hover:shadow-md";

export function KetNoi() {
  const { tt, draft, str, chk, set, luu, taiTrangThai } = useApp();
  const [zaloTk, setZaloTk] = useState("zalo");
  const [hieuRuiRo, setHieuRuiRo] = useState(false);
  const hoiQR = useRef<ReturnType<typeof setInterval>>(undefined);
  useEffect(() => () => clearInterval(hoiQR.current), []);
  if (!draft) return null;

  const goc = tt.webhook.goc || (tt.webhook.loi ? "(" + tt.webhook.loi + ")" : "(đang mở đường HTTPS — đợi vài giây)");
  const tam = laHamTam(goc);
  const qr = tt.qrTk ? tt.qrTk[zaloTk] : tt.qr;
  const c = tt.cauHinh;

  const quetQR = async () => {
    if (!hieuRuiRo) return bao("Tick “Tôi hiểu rủi ro” trước.");
    await goi("/api/zalo/qr?tk=" + zaloTk, {}); bao("Đang tạo mã QR…");
    clearInterval(hoiQR.current);
    let n = 0;
    hoiQR.current = setInterval(async () => {
      const t = await taiTrangThai().catch(() => null);
      if (t?.kenh[zaloTk] === "đang chạy" || ++n > 90) clearInterval(hoiQR.current);
    }, 2000);
  };
  const ngat = async () => {
    if (!confirm("Ngắt Zalo? Phải quét QR lại để nối.")) return;
    await goi("/api/zalo/ngat?tk=" + zaloTk, {}); taiTrangThai(); bao("Đã ngắt Zalo");
  };
  const suaTrang = (i: number, k: "id" | "ten" | "token", v: string) => set("trang", draft.trang.map((t, j) => (j === i ? { ...t, [k]: v } : t)));

  return (
    <section className="max-w-[980px] px-[26px] pb-[60px] pt-[22px] max-md:p-4">
      <h1 className="mb-1 text-[21px] font-bold tracking-tight">Kết nối kênh</h1>
      <Mo>Nối kênh nào dùng kênh đó. Tin của mọi kênh về chung Hộp thư.</Mo>
      <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-3.5">
        <Card className={theCard}>
          <Tieu mau="var(--zalo)" logo="Za" ten="Zalo cá nhân" nhan={["Quét QR"]} beta trangThai={<TrangThaiKenh tt={tt.kenh[zaloTk] || tt.kenh.zalo} />} />
          <Field label="Tài khoản (tối đa 3, tin về chung Hộp thư)">
            <Select value={zaloTk} onChange={(e) => setZaloTk(e.target.value)}><option value="zalo">Zalo 1</option><option value="zalo2">Zalo 2</option><option value="zalo3">Zalo 3</option></Select>
          </Field>
          <Alert>Kết nối không chính thức (như đăng nhập Zalo Web). Zalo có thể khoá tài khoản — nên dùng số Zalo phụ. Mở Zalo Web bằng số này sẽ làm bot ngắt.</Alert>
          <Checkbox checked={hieuRuiRo} onChange={(e) => setHieuRuiRo(e.target.checked)}>Tôi hiểu rủi ro</Checkbox>
          <div className="mt-3 flex flex-wrap gap-2"><Button variant="default" onClick={quetQR}>Hiện mã QR</Button><Button onClick={ngat}>Ngắt</Button></div>
          {qr && <div><Mo className="mt-2">Mở Zalo trên điện thoại → biểu tượng QR → quét</Mo><img alt="Mã QR đăng nhập Zalo" src={qr} className="mt-2 w-[220px] max-w-full rounded-lg bg-white p-2" /></div>}
          <Checkbox className="mt-3" {...chk("zaloNhom")}>Trả lời trong nhóm</Checkbox>
          <Field label="Trong nhóm chỉ trả lời khi tin nhắc tên"><Input placeholder="vd: em Na" {...str("zaloTen")} /></Field>
        </Card>

        <Card className={theCard}>
          <Tieu mau="#7f54b3" logo="W" ten="Đơn website (WooCommerce)" nhan={["Tự động", "Đơn hàng"]} />
          <Mo>Khách đặt trên website → đơn hiện ngay trong Đơn bán hàng (trạng thái chờ duyệt). Vào WordPress → WooCommerce → Cài đặt → Nâng cao → Webhooks → Thêm: Trạng thái <b>Hoạt động</b>, Chủ đề <b>Order created</b> (thêm một webhook nữa <b>Order updated</b> để nhận huỷ/thanh toán), dán hai dòng dưới.</Mo>
          <Field label="Delivery URL"><code>{goc + tt.webhook.woocommerce}</code></Field>
          <Field label="Secret"><code>{c.woocommerce?.biMat || ""}</code></Field>
        </Card>

        <Card className={theCard}>
          <Tieu mau="var(--fb)" logo="f" ten="Fanpage" nhan={["Dán token", "Messenger"]} trangThai={<TrangThaiKenh tt={tt.kenh.facebook} />} />
          <Mo>Tạo app ở developers.facebook.com → thêm Messenger → nối Trang → lấy Page Access Token. Không cần xác thực domain.</Mo>
          <Field label={<>Callback URL (dán vào Webhooks của app → đối tượng <b>Page</b> → bật <code>messages</code>, <code>messaging_postbacks</code>; muốn trả lời bình luận bật thêm <code>feed</code>)</>}><code>{goc + tt.webhook.facebook}</code></Field>
          {tam && <Mo>Đây là đường hầm tạm: địa chỉ đổi mỗi lần bot khởi động lại, phải dán lại vào Facebook. Dùng lâu dài: đặt tên miền riêng ở mục Zalo OA → bước 3 (dùng chung cho Facebook).</Mo>}
          <Field label="Verify token"><code>{c.facebook.maXacMinh}</code></Field>
          <Field label="App Secret (để kiểm chữ ký — nên nhập)"><Input placeholder="Chưa nhập thì ai cũng gửi tin giả được" {...str("fbSecret")} /></Field>
          {draft.trang.map((t, i) => (
            <div key={i}>
              <Field label="Page ID"><Input value={t.id} onChange={(e) => suaTrang(i, "id", e.target.value)} /></Field>
              <Field label="Tên Trang"><Input value={t.ten} onChange={(e) => suaTrang(i, "ten", e.target.value)} /></Field>
              <Field label="Page Access Token"><Input value={t.token} onChange={(e) => suaTrang(i, "token", e.target.value)} /></Field>
            </div>
          ))}
          <div className="mt-3"><Button onClick={() => set("trang", [...draft.trang, { id: "", ten: "", token: "" }])}>+ Thêm Trang</Button></div>
        </Card>

        <Card className={theCard}>
          <Tieu mau="var(--tg)" logo="✈" ten="Telegram" nhan={["Dán token"]} trangThai={<TrangThaiKenh tt={tt.kenh.telegram} />} />
          <Mo>Nhắn @BotFather → /newbot → dán token. Không cần gì thêm.</Mo>
          <Field label="Bot token"><Input {...str("tgToken")} /></Field>
          <Checkbox className="mt-3" {...chk("tgNhom")}>Trả lời trong nhóm (khi được @ hoặc nhắc tên)</Checkbox>
          <Field label="Tên gọi trong nhóm"><Input {...str("tgTen")} /></Field>
        </Card>

        <Card className={theCard}>
          <Tieu mau="var(--web)" logo="💬" ten="Website" nhan={["Dán 1 dòng"]} />
          <Mo>Khung chat nổi ở góc website của bạn. Dán dòng dưới vào trước thẻ <code>&lt;/body&gt;</code> (WordPress: plugin "Insert Headers and Footers"). Tin khách về Hộp thư như các kênh khác.</Mo>
          <code className="mt-3 block select-all rounded-lg p-2">{`<script src="${goc}/web/widget.js" async></script>`}</code>
          {tam && <Mo>Đang là đường hầm tạm — địa chỉ đổi khi bot khởi động lại. Gắn tên miền riêng để dùng lâu dài.</Mo>}
          <Field label="Tên hiện trên khung"><Input {...str("webTen")} /></Field>
          <Field label="Màu"><Input type="color" className="h-10 p-1" {...str("webMau")} /></Field>
          <Field label="Câu chào"><Input {...str("webChao")} /></Field>
        </Card>

        <Card className="col-span-full p-[18px]">
          <Tieu mau="var(--oa)" logo="OA" ten="Zalo OA" nhan={["Chính thức", "Doanh nghiệp"]} trangThai={<TrangThaiKenh tt={tt.kenh.zaloOA} />} />
          <Mo>Kênh chính thức cho doanh nghiệp. Zalo chỉ cho OA gửi tin tư vấn qua API khi OA <b>đã mua gói dịch vụ</b> (zalo.cloud/oa/pricing) — chưa có gói thì bot vẫn nhận tin về Hộp thư, còn trả lời thì làm tay ở oa.zalo.me.</Mo>
          {tt.loiOA && <Alert variant="loi">{tt.loiOA}</Alert>}
          <ol className="mt-3 grid list-decimal gap-4 pl-[22px] marker:font-bold marker:text-primary">
            <li><b>Khoá ứng dụng</b> — tạo ứng dụng ở developers.zalo.me và liên kết OA.
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(240px,100%),1fr))] gap-x-3.5">
                <Field label="App ID"><Input autoComplete="off" {...str("oaApp")} /></Field>
                <Field label={<>Khóa bí mật của ứng dụng <span title="Ở Thiết lập chung — không phải OA Secret Key ở trang Webhook">ⓘ</span></>}><Input autoComplete="off" {...str("oaSecret")} /></Field>
                <Field label={<>OA Secret Key <span title="Ở trang Webhook của ứng dụng Zalo — dùng để chặn tin giả gửi vào bot">ⓘ</span></>}><Input autoComplete="off" placeholder="Chưa nhập thì ai cũng gửi tin giả được" {...str("oaWhSecret")} /></Field>
              </div>
              <Field label="Refresh token — tạo ở API Explorer, chọn đúng ứng dụng, loại OA Access Token (mỗi mã dùng một lần)"><Input autoComplete="off" {...str("oaRefresh")} /></Field>
            </li>
            <li><b>Webhook</b> — dán vào ứng dụng Zalo, bật sự kiện <code>user_send_text</code> và <code>oa_send_text</code>.
              <p className="my-2"><code>{goc + tt.webhook.zaloOA}</code> <TenMienChip /></p>
              {tam && <Mo>Đây là đường hầm tạm: địa chỉ đổi mỗi lần bot khởi động lại, phải xác thực và dán webhook lại. Dùng lâu dài nên đặt tên miền riêng ở bước 3.</Mo>}
            </li>
            <li><b>Xác thực domain</b> — Zalo chỉ gửi webhook tới domain đã xác thực.
              <TenMien />
              <Mo className="mt-2">Ứng dụng Zalo → Xác thực domain → nhập domain của webhook ở bước 2 → chọn <b>thẻ meta</b> → dán thẻ Zalo đưa vào ô dưới → Lưu → bấm Xác thực bên Zalo. Chọn <b>tệp HTML</b> thì điền thêm tên tệp.</Mo>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(240px,100%),1fr))] gap-x-3.5">
                <Field label="Thẻ meta / nội dung tệp xác thực"><Textarea rows={2} className="min-h-11" {...str("oaXtNoiDung")} /></Field>
                <Field label="Tên tệp HTML (chỉ khi chọn cách tệp)"><Input placeholder="zalo_verifierABC123.html" {...str("oaXtTen")} /></Field>
              </div>
            </li>
          </ol>
        </Card>
      </div>
      <div className="sticky bottom-0 mt-4 flex items-center justify-between gap-3 rounded-xl border bg-card px-3.5 py-2.5 shadow-[0_-2px_10px_rgba(20,30,25,.06)]">
        <span className="text-[13px] text-muted-foreground">Token và phiên đăng nhập chỉ lưu trên máy này.</span>
        <Button variant="default" onClick={luu}>Lưu kết nối</Button>
      </div>
    </section>
  );
}

function TenMienChip() {
  const { tt } = useApp();
  const tm = tt.tenMien || {};
  const goc = tt.webhook.goc;
  const tong = tm.ten ? "tên miền riêng" : goc ? "đường hầm tạm" : "chưa có";
  return <Badge variant={tm.ten ? "ok" : "default"}>{tong}</Badge>;
}

// Tên miền riêng: gửi → hỏi lại mỗi 2 giây tới khi server cài xong (bot có thể khởi động lại giữa chừng).
function TenMien() {
  const { tt, taiTrangThai } = useApp();
  const tm = tt.tenMien || {};
  const [bat, setBat] = useState(!!tm.ten);
  const [ten, setTen] = useState(tm.ten || "");
  const [bn, setBn] = useState<{ chu: string; ok: boolean } | null>(null);
  const [nhatKy, setNhatKy] = useState("");
  const [dang, setDang] = useState(false);
  const hoi = useRef<ReturnType<typeof setInterval>>(undefined);
  useEffect(() => { setBat(!!tm.ten); setTen(tm.ten || ""); }, [tm.ten]);
  useEffect(() => () => clearInterval(hoi.current), []);

  const theoDoi = () => {
    clearInterval(hoi.current);
    setDang(true); setBn({ chu: "Đang kiểm tra…", ok: true });
    let loiLienTiep = 0;
    hoi.current = setInterval(async () => {
      let v;
      try { v = await goi("/api/ten-mien"); loiLienTiep = 0; }
      catch { if (++loiLienTiep > 20) { clearInterval(hoi.current); setDang(false); } return; }
      setNhatKy(v.nhatKy || "");
      if (v.dangChay) return;
      clearInterval(hoi.current); setDang(false);
      let chu = v.bao;
      await taiTrangThai(true).catch(() => {});
      // Đổi sang tên miền: bot chỉ còn nghe trong máy, mở lại panel qua https://<tên miền>.
      if (v.ok && v.ten && !["127.0.0.1", "localhost", v.ten].includes(location.hostname)) {
        chu += `\nChuyển sang https://${v.ten} sau 5 giây (đăng nhập lại)…`;
        setTimeout(() => (location.href = `https://${v.ten}/`), 5000);
      }
      setBn({ chu, ok: !!v.ok });
    }, 2000);
  };
  useEffect(() => { if (tm.dangChay && !hoi.current) theoDoi(); }, [tm.dangChay]); // eslint-disable-line react-hooks/exhaustive-deps

  const gui = async (t: string) => { try { await goi("/api/ten-mien", { tenMien: t }); theoDoi(); } catch (e) { bao((e as Error).message); } };
  const doiBat = (b: boolean) => {
    setBat(b);
    // Bỏ tích khi đang dùng tên miền nghĩa là quay về đường hầm.
    if (!b && tm.ten) {
      if (confirm("Bỏ tên miền riêng, quay lại đường hầm Cloudflare? Webhook ở Zalo OA / Facebook sẽ phải dán lại.")) gui(""); else setBat(true);
    }
  };
  const goiY = tm.tuDat
    ? "Tại nơi quản lý tên miền, thêm bản ghi A trỏ tên miền này về IP của VPS. Bot sẽ tự cài HTTPS (Caddy hoặc nginx + certbot) và mở cổng 80/443, mất khoảng 1–3 phút."
    : `Máy này không tự cài HTTPS được. Hãy tự trỏ tên miền về http://127.0.0.1:${tm.cong || 8790} (Cloudflare Tunnel có tên, hoặc nginx/Caddy có sẵn) rồi bấm kiểm tra.`;

  return (
    <details className="mt-2">
      <summary className="cursor-pointer">Dùng tên miền riêng (địa chỉ cố định, khuyên dùng)</summary>
      <Checkbox className="mt-2" checked={bat} onChange={(e) => doiBat(e.target.checked)}>Bật tên miền riêng</Checkbox>
      {bat && (
        <div>
          <Field label="Tên miền con dành riêng cho bot"><Input placeholder="chat.tenmien.vn" autoComplete="off" spellCheck={false} value={ten} onChange={(e) => setTen(e.target.value)} /></Field>
          <Mo>{goiY}</Mo>
          <div className="mt-3"><Button variant="default" disabled={dang} onClick={() => ten.trim() ? gui(ten.trim()) : bao("Nhập tên miền")}>Kiểm tra &amp; dùng</Button></div>
        </div>
      )}
      {bn && <p role="status" className={bn.ok ? "whitespace-pre-wrap" : "my-2 whitespace-pre-wrap rounded-lg border border-destructive-border bg-destructive-soft px-2.5 py-2 text-[13px] text-destructive"}>{bn.chu}</p>}
      {nhatKy && <details><summary className="text-[13px] text-muted-foreground">Nhật ký</summary><pre className="max-h-[260px] overflow-auto whitespace-pre-wrap text-xs">{nhatKy}</pre></details>}
    </details>
  );
}
