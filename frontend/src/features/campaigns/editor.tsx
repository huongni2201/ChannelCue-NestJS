import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Dialog } from "@/shared/ui/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import { cn } from "@/shared/lib/utils";
import type { Campaign, CampaignPreset, Group } from "./types";

const REACTIONS: [string, string][] = [["", "Không"], ["like", "👍 Thích"], ["love", "❤️ Yêu thích"], ["care", "🥰 Thương thương"], ["haha", "😆 Haha"], ["wow", "😮 Wow"]];
interface Identity { id: string; name: string; picture?: string }
interface Lookups { defaultPrompt: string; studioImages: string[] }

const fileToDataUrl = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = no; r.readAsDataURL(f); });

/** Create/edit dialog for a keyword-comment campaign. `campaign` = edit; `preset` seeds a new one. */
export function CampaignEditor({ campaign, preset, onClose, onSaved }: { campaign?: Campaign; preset?: CampaignPreset; onClose: () => void; onSaved: () => void }) {
  const [lookups, setLookups] = useState<Lookups | null>(null);
  useEffect(() => {
    const safe = <T,>(p: Promise<T>, fallback: T) => p.catch(() => fallback);
    void Promise.all([
      safe(api<{ prompt: string }>("GET", "/api/campaign-prompt").then((r) => r.prompt), ""),
      safe(api<{ kind: string; status: string; url?: string }[]>("GET", "/api/studio").then((r) => r.filter((j) => j.kind === "image" && j.status === "done" && j.url).map((j) => j.url!)), [] as string[]),
    ]).then(([defaultPrompt, studioImages]) => setLookups({ defaultPrompt, studioImages }));
  }, []);
  return <Dialog open onClose={onClose} label={campaign ? "Sửa chiến dịch" : "Chiến dịch mới"} className="w-[min(94vw,760px)]">{lookups && <Form campaign={campaign} preset={preset} lookups={lookups} onClose={onClose} onSaved={onSaved} />}</Dialog>;
}

function Form({ campaign: c, preset, lookups, onClose, onSaved }: { campaign?: Campaign; preset?: CampaignPreset; lookups: Lookups; onClose: () => void; onSaved: () => void }) {
  const { state } = useApp();
  const fbs = (state?.accounts ?? []).filter((a) => a.platform === "facebook");
  const v: Campaign = useMemo(() => c ?? ({ id: "", name: "", accountId: fbs[0]?.id ?? "", groups: [], keywords: [], comments: [], intervalMin: 480, dailyLimit: 5, active: false, dryRun: false, aiMode: true, aiPrompt: "", ...preset }), []); // eslint-disable-line react-hooks/exhaustive-deps

  const [name, setName] = useState(v.name);
  const [accountId, setAccountId] = useState(v.accountId);
  const [actAs, setActAs] = useState(() => new Set(v.actAs?.length ? v.actAs : [""]));
  const [picked, setPicked] = useState(() => new Map<string, Group>(v.groups.map((g) => [g.id, g])));
  const [keywords, setKeywords] = useState(v.keywords.join("\n"));
  const [aiMode, setAiMode] = useState(v.aiMode);
  const [prompt, setPrompt] = useState(v.aiPrompt || lookups.defaultPrompt);
  const [comments, setComments] = useState(v.comments.join("\n"));
  const [images, setImages] = useState(() => new Set(v.images ?? []));
  const [uploaded, setUploaded] = useState<string[]>([]);
  const [rate, setRate] = useState(v.imageRate ?? 0);
  const [interval, setIntervalMin] = useState(v.intervalMin);
  const [limit, setLimit] = useState(v.dailyLimit);
  const [reaction, setReaction] = useState(v.reaction ?? "");
  const [active, setActive] = useState(v.active);
  const [autoApprove, setAutoApprove] = useState(v.autoApprove ?? false);
  const [saving, setSaving] = useState(false);

  // Đọc thật trên Facebook chỉ khi bấm nút; mở form chỉ đọc cache.
  const [asked, setAsked] = useState({ id: "", n: 0 });
  const reads = asked.id === accountId ? asked.n : 0;
  // Identities (personal profile + pages) the account can comment as.
  const [identities, setIdentities] = useState<Identity[]>([]);
  const [identitiesReady, setIdentitiesReady] = useState(false);
  useEffect(() => {
    let live = true;
    setIdentitiesReady(false);
    api<{ profile?: { name?: string; picture?: string }; pages?: Identity[] }>("GET", `/api/accounts/${accountId}/destinations${reads ? "" : "?cached=1"}`)
      .then((d) => [{ id: "", name: d.profile?.name || "Trang cá nhân", picture: d.profile?.picture }, ...(d.pages ?? [])])
      .catch(() => [{ id: "", name: "Trang cá nhân" }])
      // Page đã lưu mà lần này không đọc được vẫn phải giữ, không lặng lẽ đổi sang trang cá nhân.
      .then((list) => [...list, ...[...actAs].filter((id) => id && !list.some((x) => x.id === id)).map((id) => ({ id, name: `Page không đọc được (${id})` }))])
      .then((list) => { if (live) { setIdentities(list); setIdentitiesReady(true); } });
    return () => { live = false; };
  }, [accountId, reads]); // eslint-disable-line react-hooks/exhaustive-deps
  const who = identities.find((x) => actAs.has(x.id)) ?? identities[0];

  // Groups the chosen identity has joined (cached first; a live read when the cache is empty).
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupsState, setGroupsState] = useState<"loading" | "ok" | { error: string }>("loading");
  const [groupQuery, setGroupQuery] = useState("");
  useEffect(() => {
    if (!identitiesReady) return;
    let live = true;
    setGroupsState("loading");
    const base = `/api/accounts/${accountId}/groups?actAs=${encodeURIComponent(who?.id ?? "")}`;
    api<{ groups?: Group[] }>("GET", base + "&cached=1")
      .then((d) => (reads ? api<{ groups?: Group[] }>("GET", base) : d))
      .then((d) => { if (live) { setGroups(d.groups ?? []); setGroupsState("ok"); } })
      .catch((e: Error) => { if (live) { setGroups([]); setGroupsState({ error: e.message }); } });
    return () => { live = false; };
  }, [accountId, who?.id, identitiesReady, reads]);

  const toggleIdentity = (id: string, on: boolean) => {
    const next = new Set(actAs);
    if (on) next.add(id); else next.delete(id);
    if (!next.size) return toast("Cần ít nhất một danh tính");
    const before = who?.id;
    setActAs(next);
    if (identities.find((x) => next.has(x.id))?.id !== before) setPicked(new Map()); // groups belong to the first identity
  };
  const pickAccount = (id: string) => { setAccountId(id); setPicked(new Map()); setActAs(new Set([""])); };

  // The upload loop calls this several times from one render, so read/update state functionally (and the rate through a ref).
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const setImage = (url: string, on: boolean) => {
    setImages((s) => { const n = new Set(s); if (on) n.add(url); else n.delete(url); return n; });
    if (on && rateRef.current === 0) { rateRef.current = 50; setRate(50); toast("Đã đặt tỉ lệ bình luận có ảnh 50% — kéo thanh để đổi"); }
  };
  const [uploading, setUploading] = useState(0);
  const upload = async (files: FileList | null) => {
    const list = Array.from(files ?? []);
    setUploading((n) => n + list.length);
    for (const f of list) {
      if (f.size > 15e6) { toast(`${f.name}: ảnh quá 15MB`); setUploading((n) => n - 1); continue; }
      try {
        const { url } = await api<{ url: string }>("POST", "/api/media/upload", { dataUrl: await fileToDataUrl(f) });
        setUploaded((u) => [...u, url]);
        setImage(url, true);
      } catch (e) { toast((e as Error).message); }
      finally { setUploading((n) => n - 1); }
    }
  };
  const imageList = [...new Set([...(v.images ?? []), ...lookups.studioImages, ...uploaded])];

  const save = async () => {
    setSaving(true);
    const body = {
      name, accountId, groups: [...picked.values()], keywords, comments, intervalMin: interval, dailyLimit: limit,
      aiMode, aiPrompt: prompt, actAs: identities.filter((x) => actAs.has(x.id)).map((x) => x.id), images: [...images], imageRate: rate,
      dryRun: false, confirmLive: true, reaction, active, autoApprove,
    };
    try {
      if (c) await api("PATCH", `/api/campaigns/${c.id}`, body); else await api("POST", "/api/campaigns", body);
      toast("Đã lưu chiến dịch");
      onSaved();
    } catch (e) { toast((e as Error).message); setSaving(false); }
  };

  const shownGroups = groups.filter((g) => !groupQuery || g.name.toLowerCase().includes(groupQuery.toLowerCase()));
  const section = "mt-3 block text-[13px] text-muted-foreground";
  const choice = "flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-[13px] text-foreground has-[:checked]:border-primary has-[:checked]:bg-primary-soft";

  return (
    <div>
      <h2 className="mb-1 text-base font-semibold">{c ? "Sửa chiến dịch" : "Chiến dịch mới"}</h2>
      <Field label="Tên"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Bình luận bài hỏi mua API" /></Field>
      <Field label="Tài khoản"><Select value={accountId} onChange={(e) => pickAccount(e.target.value)}>{fbs.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</Select></Field>

      <div className={section}>Bình luận với tư cách (chọn nhiều = mỗi bình luận lấy ngẫu nhiên một danh tính)
        <div className="mt-1 grid max-h-36 gap-1 overflow-auto sm:grid-cols-2">
          {identities.map((x) => (
            <label key={x.id} className={choice}>
              <input type="checkbox" className="accent-primary" checked={actAs.has(x.id)} onChange={(e) => toggleIdentity(x.id, e.target.checked)} />
              {x.picture && <img src={x.picture} alt="" className="size-6 rounded-full object-cover" />}
              <span className="truncate">{x.name}{x.id ? "" : " (trang cá nhân)"}</span>
            </label>
          ))}
        </div>
      </div>

      {identities.length > 1 && <Alert variant="error">Tài khoản này đang quản trị Page. Comment dạo bị báo spam có thể ảnh hưởng cả Page chính, nên dùng tài khoản riêng.</Alert>}

      <div className={section}>Nhóm <b className="text-foreground">{picked.size ? `(${picked.size} đã chọn)` : ""}</b> <span>· nhóm mà {who?.name || "tài khoản"} đã tham gia</span>
        <Button size="sm" variant="ghost" className="mt-1" disabled={groupsState === "loading"} onClick={() => setAsked({ id: accountId, n: reads + 1 })}>Đọc Page và nhóm từ Facebook</Button>
        <Input className="mt-1" value={groupQuery} onChange={(e) => setGroupQuery(e.target.value)} placeholder="Tìm nhóm…" />
        <div className="mt-1.5 grid max-h-48 gap-1 overflow-auto sm:grid-cols-2">
          {groupsState === "loading" && <span>đang đọc nhóm…</span>}
          {typeof groupsState === "object" && <span className="text-destructive sm:col-span-2">Không đọc được nhóm của {who?.name}: {groupsState.error}</span>}
          {groupsState === "ok" && !shownGroups.length && <span>Chưa có nhóm nào được đọc.</span>}
          {groupsState === "ok" && shownGroups.map((g) => (
            <label key={g.id} className={choice}>
              <input type="checkbox" className="accent-primary" checked={picked.has(g.id)} onChange={(e) => setPicked((p) => { const n = new Map(p); if (e.target.checked) n.set(g.id, { id: g.id, name: g.name }); else n.delete(g.id); return n; })} />
              {g.picture && <img src={g.picture} alt="" className="size-6 rounded object-cover" />}
              <span className="truncate">{g.name}</span>
            </label>
          ))}
        </div>
      </div>

      <Field label="Từ khoá (mỗi dòng một từ, để trống = mọi bài; không phân biệt dấu)"><Textarea rows={3} value={keywords} onChange={(e) => setKeywords(e.target.value)} /></Field>
      <Checkbox className="mt-3" checked={aiMode} onChange={(e) => setAiMode(e.target.checked)}>AI đọc bài rồi viết bình luận riêng cho từng bài (dùng AI đã chọn)</Checkbox>
      {aiMode ? (
        <div>
          <Field label="Hướng dẫn cho AI (để trống = dùng mẫu có sẵn)"><Textarea rows={10} value={prompt} onChange={(e) => setPrompt(e.target.value)} /></Field>
          <div className="mt-1 text-[13px] text-muted-foreground">AI đọc chữ của bài + mô tả ảnh trong bài. 8 bình luận gần nhất được gửi kèm để không lặp; trùng ý quá 60% thì viết lại một lần.</div>
        </div>
      ) : (
        <Field label="Nội dung bình luận (mỗi dòng một mẫu, dùng {chào|hi} để xoay vòng chữ)"><Textarea rows={4} value={comments} onChange={(e) => setComments(e.target.value)} /></Field>
      )}

      <div className={section}>Bình luận kèm ảnh <b className="text-foreground">{images.size ? `(${images.size} ảnh)` : ""}</b> — chọn ảnh đã tạo ở Trợ lý AI đăng bài
        <div className="mt-1.5 flex flex-wrap gap-2">
          {imageList.map((u) => (
            <label key={u} className="relative size-[72px] cursor-pointer overflow-hidden rounded-lg border has-[:checked]:ring-2 has-[:checked]:ring-primary">
              <input type="checkbox" className="absolute left-1 top-1 z-10 accent-primary" checked={images.has(u)} onChange={(e) => setImage(u, e.target.checked)} />
              <img src={u} alt="" className="size-full object-cover" />
            </label>
          ))}
          <label title="Tải ảnh từ máy lên" className="grid size-[72px] cursor-pointer place-items-center rounded-lg border border-dashed text-center text-xs">
            <input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
            <span>＋<br />Tải ảnh lên</span>
          </label>
        </div>
        <label className={section}>Tỉ lệ bình luận có ảnh: <b className="text-foreground">{rate}%</b> (còn lại là bình luận chữ)
          <input type="range" className="mt-1 w-full accent-primary" min={0} max={100} step={10} value={rate} onChange={(e) => setRate(Number(e.target.value))} />
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Quét lại mỗi (phút, tối thiểu 10)"><Input type="number" min={10} value={interval} onChange={(e) => setIntervalMin(Number(e.target.value))} /></Field>
        <Field label="Tối đa bình luận/ngày"><Input type="number" min={1} max={50} value={limit} onChange={(e) => setLimit(Number(e.target.value))} /></Field>
      </div>
      <Field label="Thả cảm xúc kèm theo"><Select value={reaction} onChange={(e) => setReaction(e.target.value)}>{REACTIONS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Select></Field>
      <Checkbox className="mt-3" checked={active} onChange={(e) => setActive(e.target.checked)}>Bật tự chạy theo lịch</Checkbox>
      <Checkbox className="mt-3" checked={autoApprove} onChange={(e) => setAutoApprove(e.target.checked)}>Đăng không cần duyệt khi chế độ là "AI tự chăm sóc" (tắt = bình luận nằm ở Chờ duyệt)</Checkbox>

      <div className={cn("mt-4 flex justify-end gap-2")}>
        <Button size="sm" variant="ghost" onClick={onClose}>Huỷ</Button>
        <Button size="sm" variant="default" disabled={saving || uploading > 0 || !identitiesReady} onClick={save}>{uploading > 0 ? `Đang tải ${uploading} ảnh…` : "Lưu"}</Button>
      </div>
    </div>
  );
}
