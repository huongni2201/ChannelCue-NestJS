import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Rotation } from "./rotate";
import { GroupPicker, accountSelect, act, useFbAccounts, type PickedGroup } from "./shared";

type Format = "status" | "background" | "link" | "photo" | "video";
const FORMATS: [Format, string][] = [["status", "Chỉ chữ"], ["background", "Chữ nền màu"], ["link", "Chữ + link xem trước"], ["photo", "Chữ + ảnh"], ["video", "Chữ + video"]];
const BACKGROUNDS = ["#5b2bd1", "#c4161c", "#1c1e21", "linear-gradient(135deg,#f5515f,#3b8bff)", "linear-gradient(135deg,#8e2de2,#ff2e8a)", "linear-gradient(135deg,#fbd72b,#f9484a)", "linear-gradient(135deg,#434343,#000)", "linear-gradient(135deg,#0f2b5b,#1e5fa8)"];
const MAX_BACKGROUND_CHARS = 130;
const isVideo = (u: string) => /\.mp4$/i.test(u);
const toLocalInput = (iso?: string) => { const d = iso ? new Date(iso) : null; return d && !Number.isNaN(d.getTime()) ? new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ""; };
const readDataUrl = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = no; r.readAsDataURL(f); });

/** Create/edit dialog for a group-post rotation. */
export function RotationEditor({ rotation, onClose, onSaved }: { rotation?: Rotation; onClose: () => void; onSaved: () => void }) {
  const fbs = useFbAccounts();
  if (!fbs.length) { queueMicrotask(() => { toast("Cần thêm một tài khoản Facebook trước"); onClose(); }); return null; }
  return <Dialog open onClose={onClose} className="w-[min(94vw,760px)]"><Form rotation={rotation} fbs={fbs} onClose={onClose} onSaved={onSaved} /></Dialog>;
}

function Form({ rotation: r, fbs, onClose, onSaved }: { rotation?: Rotation; fbs: { id: string; label: string }[]; onClose: () => void; onSaved: () => void }) {
  const v = useMemo<Rotation>(() => r ?? { name: "", accountId: fbs[0].id, status: "draft", groups: [], variants: [""], images: [], link: "", format: "status", background: 1, skipApproval: true, autoLike: true, firstComment: "", gapMin: 60, gapMax: 120, dryRun: false, stats: { total: 0, left: 0, ok: 0, pending: 0, skipped: 0, failed: 0 } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const initialFormat: Format = (v.format as Format) || ((v.images ?? []).some(isVideo) ? "video" : v.images?.length ? "photo" : v.link ? "link" : "status");

  const [name, setName] = useState(v.name);
  const [accountId, setAccountId] = useState(v.accountId);
  const [picked, setPicked] = useState(() => new Map<string, PickedGroup>(v.groups.map((g) => [g.id, g])));
  const [format, setFormat] = useState<Format>(initialFormat);
  const [background, setBackground] = useState(v.background || 1);
  const [variants, setVariants] = useState(() => [...v.variants, "", "", "", ""].slice(0, 4));
  const [activeVariant, setActiveVariant] = useState(0);
  const [mediaUrls, setMediaUrls] = useState<string[]>(v.images ?? []);
  const [chosen, setChosen] = useState(() => new Set(v.images ?? []));
  const [link, setLink] = useState(v.link ?? "");
  const [gapMin, setGapMin] = useState(v.gapMin);
  const [gapMax, setGapMax] = useState(v.gapMax);
  const [skipApproval, setSkipApproval] = useState(!!v.skipApproval);
  const [autoLike, setAutoLike] = useState(!!v.autoLike);
  const [aiRewrite, setAiRewrite] = useState(!!v.aiRewrite);
  const [firstComment, setFirstComment] = useState(v.firstComment ?? "");
  const [startAt, setStartAt] = useState(toLocalInput(v.startAt));
  const [saving, setSaving] = useState(false);

  const wantsVideo = format === "video";
  const wantsMedia = format === "photo" || format === "video";
  const visibleMedia = mediaUrls.filter((u) => isVideo(u) === wantsVideo);
  const filled = variants.filter((t) => t.trim()).length;
  const n = picked.size, a = gapMin || 60, b = Math.max(a, gapMax || 120);
  const eta = n ? `${n} nhóm · ước tính xong sau khoảng ${Math.round((n * 45 + ((n - 1) * (a + b)) / 2) / 60)} phút (mỗi lượt mở trình duyệt mất ~45 giây).` : "";
  const tooLong = format === "background" ? variants.findIndex((t) => t.length > MAX_BACKGROUND_CHARS) : -1;
  const formatNote = format !== "background" ? "" : tooLong >= 0 ? `Bản ${tooLong + 1} dài quá ${MAX_BACKGROUND_CHARS} ký tự — Facebook sẽ bỏ nền màu.` : "Nhóm nào tắt nền màu thì lượt đó báo lỗi rõ, không đăng chữ trơn.";

  const upload = async (files: FileList | null) => {
    for (const f of Array.from(files ?? [])) {
      const vid = f.type === "video/mp4";
      if (f.size > (vid ? 45e6 : 15e6)) { toast(`${f.name}: ${vid ? "video quá 45MB" : "ảnh quá 15MB"}`); continue; }
      const res = await act(async () => api<{ url: string }>("POST", "/api/media/upload", { dataUrl: await readDataUrl(f) }));
      if (!res?.url) continue;
      setMediaUrls((u) => [...u, res.url]);
      setChosen((c) => { const next = new Set(c); if (vid) for (const x of c) if (isVideo(x)) next.delete(x); next.add(res.url); return next; }); // one video at a time
    }
  };

  const save = async (start: boolean) => {
    setSaving(true);
    const body = {
      id: r?.id, name, accountId, groups: [...picked.values()], variants,
      images: wantsMedia ? visibleMedia.filter((u) => chosen.has(u)) : [], link: format === "link" ? link : "", format, background, gapMin, gapMax,
      aiRewrite, skipApproval, autoLike, firstComment, startAt: startAt ? new Date(startAt).toISOString() : "", dryRun: false,
    };
    const saved = await act(() => api<{ id: string }>("POST", "/api/mk/rotations", body));
    if (saved) {
      if (start) await act(() => api("POST", `/api/mk/rotations/${saved.id}/start`), "Đã bắt đầu đăng"); else toast("Đã lưu");
      return onSaved();
    }
    setSaving(false);
  };

  const chip = "rounded-full border bg-card px-3 py-1.5 text-[13px]";
  return (
    <div>
      <h2 className="mb-1 text-base font-semibold">{r?.id ? "Sửa lượt đăng nhóm" : "Soạn bài đăng nhóm"}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Tên lượt đăng"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Sale cuối tuần" /></Field>
        <Field label="Tài khoản đăng"><Select value={accountId} onChange={(e) => { setAccountId(e.target.value); setPicked(new Map()); }}>{accountSelect(fbs)}</Select></Field>
      </div>
      <GroupPicker accountId={accountId} picked={picked} onChange={setPicked} label="Nhóm sẽ đăng" withCheck />

      <div className="mt-3 text-[13px] text-muted-foreground">Loại bài
        <div className="mt-1 flex flex-wrap gap-1.5">{FORMATS.map(([k, label]) => <button key={k} type="button" onClick={() => setFormat(k)} className={cn(chip, k === format && "border-primary bg-primary-soft font-semibold text-accent")}>{label}</button>)}</div>
        {format === "background" && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">Nền:
            {BACKGROUNDS.map((c, i) => <button key={c} type="button" aria-label={`Nền ${i + 1}`} onClick={() => setBackground(i + 1)} style={{ background: c }} className={cn("size-7 rounded-full border-2 border-transparent", background === i + 1 && "border-foreground")} />)}
            <span>mỗi bản tối đa {MAX_BACKGROUND_CHARS} ký tự, không kèm ảnh</span>
          </div>
        )}
        {formatNote && <div className="mt-2 rounded-lg bg-warning-soft px-3 py-2 text-warning">{formatNote}</div>}
      </div>

      <div className="mt-3 text-[13px] text-muted-foreground">Nội dung — tối đa 4 phiên bản, đăng xoay vòng. Dùng {"{chào|hi|xin chào}"} để đổi chữ mỗi lần.
        <div className="mt-1 inline-flex gap-0.5 rounded-[10px] bg-muted p-[3px]">{variants.map((_, i) => <button key={i} type="button" onClick={() => setActiveVariant(i)} className={cn("rounded-lg px-3 py-1 text-[13px]", i === activeVariant && "bg-card text-foreground shadow-sm")}>Bản {i + 1}</button>)}</div>
        <Textarea rows={7} className="mt-1" value={variants[activeVariant]} maxLength={format === "background" ? MAX_BACKGROUND_CHARS : 63206} placeholder={activeVariant ? "Để trống nếu không cần" : "Nội dung bài đăng…"}
          onChange={(e) => setVariants(variants.map((t, i) => (i === activeVariant ? e.target.value : t)))} />
        {filled > 1 && <div>{filled} phiên bản: nhóm 1 dùng bản 1, nhóm 2 dùng bản 2… rồi quay lại bản 1.</div>}
      </div>

      {wantsMedia && (
        <div className="mt-3 text-[13px] text-muted-foreground">{wantsVideo ? "Video kèm bài (1 video MP4, tối đa 45MB) " : "Ảnh kèm bài (tối đa 10) "}<b className="text-foreground">{visibleMedia.filter((u) => chosen.has(u)).length || ""}</b>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {visibleMedia.map((u) => (
              <label key={u} className="relative size-[72px] cursor-pointer overflow-hidden rounded-lg border has-[:checked]:ring-2 has-[:checked]:ring-primary">
                <input type="checkbox" className="absolute left-1 top-1 z-10 accent-primary" checked={chosen.has(u)} onChange={(e) => setChosen((c) => { const next = new Set(c); if (e.target.checked) next.add(u); else next.delete(u); return next; })} />
                {isVideo(u) ? <video src={u} muted className="size-full object-cover" /> : <img src={u} alt="" className="size-full object-cover" />}
              </label>
            ))}
            <label className="grid size-[72px] cursor-pointer place-items-center rounded-lg border border-dashed text-center text-xs">
              <input type="file" hidden accept={wantsVideo ? "video/mp4" : "image/png,image/jpeg,image/webp"} multiple={!wantsVideo} onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
              <span>＋<br />{wantsVideo ? "Tải video lên" : "Tải ảnh lên"}</span>
            </label>
          </div>
        </div>
      )}
      {format === "link" && <Field label="Link sẽ hiện thẻ xem trước dưới bài"><Input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" /></Field>}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Cách nhau ít nhất (giây)"><Input type="number" min={30} value={gapMin} onChange={(e) => setGapMin(Number(e.target.value))} /></Field>
        <Field label="Nhiều nhất (giây)"><Input type="number" min={30} value={gapMax} onChange={(e) => setGapMax(Number(e.target.value))} /></Field>
      </div>
      {eta && <div className="mt-1 text-[13px] text-muted-foreground">{eta}</div>}
      <Checkbox className="mt-3" checked={aiRewrite} onChange={(e) => setAiRewrite(e.target.checked)}>Viết lại mỗi nhóm một bản bằng AI (tránh bị coi là spam)</Checkbox>
      {aiRewrite && <div className="ml-6 mt-1 text-xs text-muted-foreground">Nhà cung cấp AI và số tab chọn ở Cài đặt. Viết lại xong mới bắt đầu đăng, mỗi bản mất 10–60 giây; bản nào lỗi thì đăng bản gốc.</div>}
      <Checkbox className="mt-2" checked={skipApproval} onChange={(e) => setSkipApproval(e.target.checked)}>Bỏ qua nhóm phải chờ quản trị viên duyệt (máy tự nhớ sau lần đăng đầu)</Checkbox>
      <Checkbox className="mt-2" checked={autoLike} onChange={(e) => setAutoLike(e.target.checked)}>Tự thích bài sau khi đăng</Checkbox>
      <Field label="Bình luận đầu tiên dưới bài (để trống = không bình luận)"><Input value={firstComment} onChange={(e) => setFirstComment(e.target.value)} placeholder="VD: {Inbox|Nhắn tin} mình để nhận báo giá nhé" /></Field>
      <Field label="Bắt đầu lúc (để trống = ngay khi bấm Bắt đầu)"><Input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} /></Field>
      <div className="mt-4 flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onClose}>Huỷ</Button>
        <Button size="sm" disabled={saving} onClick={() => save(false)}>Lưu nháp</Button>
        <Button size="sm" variant="default" disabled={saving} onClick={() => save(true)}>Lưu & bắt đầu</Button>
      </div>
    </div>
  );
}
