import { useState } from "react";
import { profileChanged } from "@/dashboard/badge-events";
import { api } from "./api";
import { useApp } from "./context";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Input, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";

const toLines = (items?: string[]) => (items || []).join("\n");
const fromLines = (text: string) => text.split("\n").map((s) => s.trim()).filter(Boolean);

/** Ngành và từ khoá cho nghiên cứu thị trường; để trống thì nghiên cứu thị trường không chạy. */
export function BusinessProfileCard() {
  const { status, reloadStatus } = useApp();
  const saved = status.config.businessProfile;
  const initial = saved ?? status.config.businessProfileDraft;
  const [name, setName] = useState(initial?.name || "");
  const [industry, setIndustry] = useState(initial?.industry || "");
  const [keywords, setKeywords] = useState(toLines(initial?.searchKeywords));
  const [competitors, setCompetitors] = useState(toLines(initial?.competitors));
  const brandFields = [["products", "Sản phẩm / dịch vụ và giá"], ["audience", "Khách hàng mục tiêu"], ["usp", "Điểm khác biệt"], ["tone", "Giọng thương hiệu"], ["avoid", "Nội dung cần tránh"]] as const;
  const [brand, setBrand] = useState(() => Object.fromEntries(brandFields.map(([key]) => [key, initial?.[key] ?? ""])));
  const [saving, setSaving] = useState(false);

  const [error, setError] = useState("");
  const searchKeywords = fromLines(keywords);
  const channels = fromLines(competitors);
  const overLimit = searchKeywords.length > 10 || channels.length > 10;
  const save = async (remove = false) => {
    if (saving || (remove && !window.confirm("Xoá hồ sơ doanh nghiệp và dừng nghiên cứu thị trường tự động?"))) return;
    setSaving(true);
    setError("");
    try {
      if (remove) {
        await api.businessProfile.remove();
        setName(""); setIndustry(""); setKeywords(""); setCompetitors(""); setBrand({});
      } else {
        await api.businessProfile.save({ name, industry, searchKeywords, competitors: channels, ...brand });
      }
      profileChanged();
      toast(remove ? "Đã xoá hồ sơ doanh nghiệp" : "Đã lưu hồ sơ doanh nghiệp");
      await reloadStatus(false).catch(() => setError("Đã ghi thay đổi. Hãy tải lại trang để xem trạng thái mới."));
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  };

  return (
    <Card className="max-w-3xl">
      <h2 className="font-semibold">Thông tin cho trợ lý AI</h2>
      <p className="mt-1 text-sm text-muted-foreground">AI dùng tên và ngành hàng để đề xuất công việc. Thêm ít nhất một từ khoá để nghiên cứu thị trường. Nhập mỗi từ khoá hoặc đối thủ trên một dòng.</p>
      <fieldset disabled={saving} className="grid min-w-0 gap-x-4 sm:grid-cols-2">
        <Field label="Tên cửa hàng (bắt buộc)"><Input maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Ngành hàng (bắt buộc, vd. đồ gỗ nội thất)"><Input maxLength={100} value={industry} onChange={(e) => setIndustry(e.target.value)} /></Field>
        <Field label="Từ khoá tìm kiếm trên mạng xã hội"><Textarea className="min-h-16" value={keywords} onChange={(e) => setKeywords(e.target.value)} /></Field>
        <Field label="Kênh TikTok đối thủ (tên người dùng, không có @)"><Textarea className="min-h-12" value={competitors} onChange={(e) => setCompetitors(e.target.value)} /></Field>
        {brandFields.map(([key,label]) => <Field key={key} label={label}><Textarea maxLength={1500} value={brand[key] ?? ""} onChange={e => setBrand(current => ({ ...current, [key]: e.target.value }))} /></Field>)}
      </fieldset>
      <p className="mt-2 text-xs text-muted-foreground">{searchKeywords.length}/10 từ khoá · {channels.length}/10 đối thủ</p>
      {(error || overLimit) && <p role="alert" className="mt-2 text-sm text-destructive">{overLimit ? "Mỗi danh sách tối đa 10 mục." : error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="default" disabled={saving || overLimit || !name.trim() || !industry.trim()} onClick={() => save()}>Lưu hồ sơ</Button>
        {saved && <Button variant="ghost" className="text-destructive" disabled={saving} onClick={() => save(true)}>Xoá hồ sơ</Button>}
      </div>
    </Card>
  );
}
