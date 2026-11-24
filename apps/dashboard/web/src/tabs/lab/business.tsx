import { useEffect, useState } from "react";
import { ActionButton } from "@/components/action-button";
import { Card } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";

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
  const [saved, setSaved] = useState<Business | null>(null);
  const [form, setForm] = useState<Business>({});
  const load = async () => { const b = await api<Business>("GET", "/api/business"); setSaved(b); setForm(b); };
  useEffect(() => { load().catch((e) => toast(e.message)); }, []);
  if (!saved) return null;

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
