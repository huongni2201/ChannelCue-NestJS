import { useApp } from "@/app-context";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/input";
import { Trang } from "@/components/trang";

const MODEL: [string, string][] = [
  ["deepseek-v4-flash", "deepseek-v4-flash — rẻ nhất, đủ cho tư vấn"], ["deepseek-v4.1-flash", "deepseek-v4.1-flash"],
  ["gemini-3.8-flash", "gemini-3.8-flash"], ["kimi-k3", "kimi-k3"], ["claude-sonnet-5-5", "claude-sonnet-5-5 — hay nhất, đắt hơn"],
];

export function CachTraLoi() {
  const { tt, draft, str, chk, luu } = useApp();
  if (!draft) return null;
  const c = tt.cauHinh;
  return (
    <Trang tieuDe="Cách trả lời">
      <Card className="mt-4">
        <Field label="Bot là ai, xưng hô thế nào (ngắn gọn — càng dài càng tốn token mỗi tin)"><Textarea {...str("vaiTro")} /></Field>
        <Field label="Model AI"><Select {...str("model")}>{MODEL.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select></Field>
        <Field label={<>Hỏi nhanh — trả ngay, không tốn token. Mỗi dòng: <code>từ khoá|từ khoá khác =&gt; câu trả lời</code></>}>
          <Textarea placeholder="dia chi|o dau => Shop ở 12 Lê Lợi, Q1. Mở cửa 8h-22h." {...str("hoiNhanh")} />
        </Field>
        <Field label="Giờ bot hoạt động (vd 08:00-22:00, để trống = cả ngày)"><Input {...str("gio")} /></Field>
        <Field label="Câu trả lời ngoài giờ (trống = im lặng)"><Input {...str("ngoaiGio")} /></Field>
        <Field label="Câu trả lời khi AI lỗi (trống = im lặng)"><Input {...str("khiLoi")} /></Field>
        <Checkbox className="mt-3" {...chk("chuyenChu")}>Câu bot không biết → hỏi chủ qua Zalo/Telegram, chủ trả lời là khách nhận được</Checkbox>
        <p className="mt-2 text-[13px] text-muted-foreground">
          {c.baoChu?.kenh
            ? <>Đang báo về: <b>{c.baoChu.ten || c.baoChu.kenh}</b> ({c.baoChu.kenh}). Muốn đổi người nhận: nhắn mã <code>{c.maChu}</code> từ tài khoản mới tới bot.</>
            : <>Chưa nối. Từ Zalo hoặc Telegram cá nhân của bạn, nhắn mã <code>{c.maChu}</code> tới bot (Zalo của shop hoặc bot Telegram) — bot báo "Đã nối" là xong. Trả lời khách bằng cách gõ <code>#số nội dung</code>.</>}
        </p>
        <Field label="Câu bot nói với khách trong lúc chờ chủ"><Input placeholder="Dạ câu này em xin phép kiểm tra lại rồi báo anh/chị ngay ạ." {...str("cauCho")} /></Field>
        <details className="mt-3">
          <summary className="cursor-pointer text-[13px] text-muted-foreground">Nâng cao</summary>
          <Field label="API key RevidAPI"><Input {...str("khoa")} /></Field>
          <Field label="Độ dài trả lời tối đa (token)"><Input type="number" min={300} max={2000} {...str("toiDaRa")} /></Field>
          <Field label="Model dự phòng khi model chính chậm">
            <Select {...str("modelDuPhong")}><option value="">Không dùng</option>{["kimi-k3", "deepseek-v4.1-flash", "gemini-3.8-flash"].map((m) => <option key={m}>{m}</option>)}</Select>
          </Field>
          <Field label="Chờ model chính tối đa (giây)"><Input type="number" min={8} max={90} {...str("hanGiay")} /></Field>
        </details>
        <div className="mt-3"><Button variant="default" onClick={luu}>Lưu</Button></div>
      </Card>
    </Trang>
  );
}
