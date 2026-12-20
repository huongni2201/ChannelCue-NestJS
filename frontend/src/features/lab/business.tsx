import { useCallback, useEffect, useState } from "react";
import { ActionButton } from "@/shared/ui/action-button";
import { Card } from "@/shared/ui/card";
import { Field, Input, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { useRemote } from "@/shared/lib/use-remote";
import { api, get } from "@/dashboard/api";

const FIELDS: [key: string, label: string, multiline: boolean, placeholder: string][] = [
  ["name", "Tên doanh nghiệp / thương hiệu", false, "Ví dụ: Tiệm bánh Mây"],
  ["industry", "Ngành", false, "Ví dụ: bánh ngọt, giao trong nội thành Hà Nội"],
  ["products", "Sản phẩm / dịch vụ chính, giá", true, "Bánh kem bắp 250k, bánh mousse 180k…"],
  ["audience", "Khách hàng mục tiêu", true, "Dân văn phòng 25-35 tuổi, mua sinh nhật, quà tặng"],
  ["usp", "Điểm khác biệt", true, "Ít ngọt, làm trong ngày, giao 2 giờ"],
  ["tone", "Giọng thương hiệu", false, "Thân thiện, xưng mình – bạn"],
  ["avoid", "Điều không được nói", true, "Không hứa giảm cân, không so sánh tên đối thủ"],
];
type Business = Record<string, string> & { at?: string };

export function BusinessTab() {

  const [form, setForm] = useState<Business>({});
  const read = useCallback((signal: AbortSignal) => get<Business>("/api/business", signal), []);
  const { data: saved, error, reload: load } = useRemote(read);
  useEffect(() => { if (saved) setForm(saved); }, [saved]);
  if (!saved) return <p role="status">{error ?? "Đang tải…"} {error && <button onClick={load}>Thử lại</button>}</p>;

  return (
    <div>
      <p className="mb-3 text-muted-foreground">AI dùng hồ sơ này cho mọi việc: nghiên cứu, viết bài, chatbot, làm lại video. Điền càng cụ thể, bài càng đúng giọng.</p>
      <Card>
        {FIELDS.map(([key, label, multiline, placeholder]) => (
          <Field key={key} label={label}>
            {multiline
              ? <Textarea rows={2} className="min-h-0" value={form[key] ?? ""} placeholder={placeholder} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
              : <Input value={form[key] ?? ""} placeholder={placeholder} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />}
          </Field>
        ))}
        <div className="mt-3 flex items-center gap-3">
          <ActionButton variant="default" size="sm" onAction={async () => {
            await api("PATCH", "/api/business", Object.fromEntries(FIELDS.map(([k]) => [k, form[k] ?? ""])));
            toast("Đã lưu hồ sơ doanh nghiệp");
            await load();
          }}>Lưu hồ sơ</ActionButton>
          {saved.at && <span className="text-muted-foreground">Lưu lần cuối {new Date(saved.at).toLocaleString("vi-VN")}</span>}
        </div>
      </Card>
    </div>
  );
}
