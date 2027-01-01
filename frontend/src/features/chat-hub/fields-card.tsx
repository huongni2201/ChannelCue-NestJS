import { useEffect, useState } from "react";
import { DEFAULT_FIELD_ID, type FieldInfo } from "@shared/fields";
import { api } from "@/dashboard/api";
import { useFields } from "@/dashboard/field-context";
import { pendingWrites } from "@/shared/lib/http";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Input, Select, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";

/** Thêm, đổi tên, xoá lĩnh vực. Sửa lĩnh vực đang chọn, cùng lĩnh vực với thẻ hồ sơ bên dưới. */
export function FieldsCard() {
  const { fields, current, pages, loaded, reload, select } = useFields();
  const isDefault = current.id === DEFAULT_FIELD_ID;
  const [form, setForm] = useState({ name: current.name, tiktok: current.tiktok, brief: current.brief, persona: current.persona });
  const [added, setAdded] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pageError, setPageError] = useState("");
  const input = (key: keyof typeof form) => ({ value: form[key], onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })) });

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await work(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  // Page mới lấy từ Facebook chỉ có sau khi đọc lại. Chưa tải được lúc mở app thì không đọc lại: ô nhập đang giữ tên giữ chỗ.
  useEffect(() => { if (loaded) void reload().catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const assign = (pageId: string, fieldId: string) => run(async () => {
    setPageError("");
    try { await api("PATCH", `/api/fields/pages/${pageId}`, { fieldId }); }
    catch (e) { setPageError((e as Error).message); return; }
    await reload();
    toast("Đã gán Page");
  });
  const save = () => run(async () => {
    const { name, tiktok } = form;
    // Mặc định không nhận mô tả và giọng: hai ô đó nằm ở Trợ lý AI và Chatbot.
    await api("PATCH", `/api/fields/${current.id}`, isDefault ? { name, tiktok } : form);
    toast("Đã lưu lĩnh vực");
    await reload();
  });
  const add = () => run(async () => {
    const field = await api<FieldInfo>("POST", "/api/fields", { name: added });
    setAdded("");
    await reload();
    toast(`Đã thêm lĩnh vực “${field.name}”`);
    select(field.id);
  });
  const remove = () => {
    const running = pendingWrites() > 0 ? " Đang có việc AI chạy. Xoá lĩnh vực thì kết quả của việc đó có thể bị mất. Vẫn xoá?" : "";
    if (!window.confirm(`Xoá lĩnh vực “${current.name}”? Hồ sơ, ý tưởng, đối thủ, ghi nhớ, nghiên cứu và bản nháp AI của lĩnh vực này mất theo, không lấy lại được.${running}`)) return;
    void run(async () => {
      await api("DELETE", `/api/fields/${current.id}`);
      toast("Đã xoá lĩnh vực");
      await reload();
    });
  };

  if (!loaded) return (
    <Card className="max-w-3xl">
      <h2 className="font-semibold">Lĩnh vực</h2>
      <p role="alert" className="my-2 text-sm text-destructive">Không tải được danh sách lĩnh vực nên chưa sửa được ở đây.</p>
      <Button onClick={() => location.reload()}>Tải lại trang</Button>
    </Card>
  );

  return (
    <Card className="max-w-3xl">
      <h2 className="font-semibold">Lĩnh vực</h2>
      <p className="mt-1 text-sm text-muted-foreground">Mỗi ngành bạn bán có hồ sơ riêng. Bot và Hộp thư luôn dùng lĩnh vực “{fields[0].name}”.</p>
      <div className="grid min-w-0 gap-x-4 sm:grid-cols-2">
        <Field label="Tên lĩnh vực"><Input maxLength={100} disabled={busy} {...input("name")} /></Field>
        <Field label="Tài khoản TikTok"><Input maxLength={100} disabled={busy} {...input("tiktok")} /></Field>
        {!isDefault && <>
          <Field label="Mô tả thêm cho AI"><Textarea maxLength={4000} disabled={busy} {...input("brief")} /></Field>
          <Field label="Giọng và cách xưng hô"><Textarea maxLength={1000} disabled={busy} {...input("persona")} /></Field>
        </>}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="default" disabled={busy || !form.name.trim()} onClick={save}>Lưu lĩnh vực</Button>
        {!isDefault && <Button variant="ghost" className="text-destructive" disabled={busy} onClick={remove}>Xoá lĩnh vực</Button>}
      </div>
      {fields.length > 1 && pages.length > 0 && (
        <div className="mt-4 border-t border-border pt-4">
          <h3 className="text-sm font-semibold">Page thuộc lĩnh vực nào</h3>
          {pageError && <p role="alert" className="mt-2 text-sm text-destructive">{pageError}</p>}
          <ul className="mt-2 grid gap-2">
            {[...pages].sort((a, b) => Number(!!a.fieldId) - Number(!!b.fieldId)).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="min-w-0 flex-1 basis-40 break-words">{p.name}{!p.fieldId && <span className="block text-xs text-warning">Chưa gán: chưa đăng được, bot chưa trả lời</span>}</span>
                <Select aria-label={`Lĩnh vực của ${p.name}`} className="w-auto max-w-full" disabled={busy} value={p.fieldId ?? ""} onChange={(e) => void assign(p.id, e.target.value)}>
                  {!p.fieldId && <option value="" disabled>Chưa gán</option>}
                  {fields.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </Select>
              </li>
            ))}
          </ul>
        </div>
      )}
      <form className="mt-4 flex gap-2 border-t border-border pt-4" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <Input aria-label="Tên lĩnh vực mới" className="min-w-0 flex-1" maxLength={100} disabled={busy} placeholder="Ví dụ: Thời trang" value={added} onChange={(e) => setAdded(e.target.value)} />
        <Button type="submit" disabled={busy || !added.trim()}>Thêm</Button>
      </form>
    </Card>
  );
}
