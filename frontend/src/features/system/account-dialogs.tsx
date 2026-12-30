import { useEffect, useState } from "react";
import { Icon } from "@/shared/ui/icons";
import { useApp } from "@/dashboard/app-context";
import { AccountAvatar } from "@/dashboard/account-avatar";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Segmented } from "@/shared/ui/choice";
import { Dialog } from "@/shared/ui/dialog";
import { Field, Input, Select, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import { dateTime } from "@/shared/lib/time";
import { STATUS_TEXT, accountDialog, maskProxy, shortPlatform } from "@/dashboard/accounts";

const DIALOG_LABEL = { add: "Thêm tài khoản", bulk: "Nhập hàng loạt", edit: "Sửa tài khoản", channel: "Thông tin kênh" };

export function AccountDialogsHost() {
  const dialog = accountDialog.use();
  const close = () => accountDialog.set(null);
  if (!dialog) return null;
  return (
    <Dialog open onClose={close} label={DIALOG_LABEL[dialog.kind]}>
      {dialog.kind === "add" && <AddAccount onClose={close} />}
      {dialog.kind === "bulk" && <BulkImport onClose={close} />}
      {dialog.kind === "edit" && <EditAccount id={dialog.id} onClose={close} />}
      {dialog.kind === "channel" && <ChannelDrawer id={dialog.id} initialTab={dialog.tab} onClose={close} />}
    </Dialog>
  );
}

const Header = ({ title, onClose }: { title: string; onClose: () => void }) => (
  <div className="mb-1 flex items-center"><h2 className="m-0 text-base font-semibold">{title}</h2><Button size="sm" variant="ghost" className="ml-auto" aria-label="Đóng" onClick={onClose}><Icon name="x" size={16} /></Button></div>
);
const Actions = ({ onClose, onSave, saveLabel }: { onClose: () => void; onSave: () => void; saveLabel: string }) => (
  <div className="mt-4 flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Huỷ</Button><Button variant="default" onClick={onSave}>{saveLabel}</Button></div>
);

function AddAccount({ onClose }: { onClose: () => void }) {
  const { state, reload } = useApp();
  const platforms = state?.platforms ?? [];
  const [mode, setMode] = useState<"browser" | "cookie">("browser");
  const [form, setForm] = useState({ platform: platforms[0]?.platform ?? "", label: "", cookies: "", proxy: "" });
  const save = async () => {
    const byCookie = mode === "cookie";
    try {
      await api("POST", "/api/accounts", { platform: form.platform, label: form.label.trim() || undefined, proxy: form.proxy.trim() || undefined, ...(byCookie ? { cookies: form.cookies.trim() } : { pending: true }) });
      toast(byCookie ? "Đã thêm tài khoản" : "Đã thêm. Vào Thiết lập → Tài khoản, bấm “Đăng nhập” để mở Chrome."); onClose(); await reload();
    } catch (e) { toast((e as Error).message); }
  };
  return (
    <div>
      <Header title="Thêm tài khoản" onClose={onClose} />
      <div className="mt-2"><Segmented label="Cách thêm" value={mode} onChange={setMode} options={[["browser", "Đăng nhập bằng trình duyệt"], ["cookie", "Dán cookie"]]} /></div>
      <Field label="Nền tảng"><Select value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>{platforms.map((p) => <option key={p.platform} value={p.platform}>{mode === "cookie" ? `${p.label} (${(p.requiredCookies ?? []).join(", ")})` : p.label}</option>)}</Select></Field>
      {["gemini", "muse"].includes(form.platform) && <Alert>Tài khoản AI web chỉ dùng để tạo video. Cần tự đăng nhập, mật khẩu không được lưu. Điều khiển web AI bằng tự động hoá thường trái điều khoản, tài khoản có thể bị khoá.{form.platform === "gemini" && " Gemini dùng đăng nhập Google: dán cookie .google.com là trao cả tài khoản Google — nên dùng “Đăng nhập bằng trình duyệt” (profile riêng)."}</Alert>}
      <Field label="Tên gợi nhớ"><Input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="vd: Acc bán hàng 1" /></Field>
      {mode === "cookie" ? (
        <Field label="Cookie">
          <Textarea value={form.cookies} onChange={(e) => setForm({ ...form, cookies: e.target.value })} placeholder="c_user=1000...; xs=...; datr=..." />
          <div className="mt-1 text-xs text-muted-foreground">Dán cookie dạng “a=1; b=2” hoặc JSON {"{a:1}"}. Với Facebook cần c_user + xs; TikTok cần sessionid; Zalo cần zpsid.</div>
        </Field>
      ) : (
        <div className="mt-3 text-xs text-muted-foreground">Bấm “Thêm” để lưu tài khoản. Sau đó bấm “Đăng nhập” ở dòng đó → cửa sổ Chrome riêng hiện ra → tự đăng nhập (Gemini, Muse, Facebook… đều được, kể cả 2FA).</div>
      )}
      <Field label="Proxy (tuỳ chọn)"><Input value={form.proxy} onChange={(e) => setForm({ ...form, proxy: e.target.value })} placeholder="http://user:pass@host:port" /></Field>
      <Actions onClose={onClose} onSave={save} saveLabel="Thêm" />
    </div>
  );
}

function BulkImport({ onClose }: { onClose: () => void }) {
  const { state, reload } = useApp();
  const [platform, setPlatform] = useState(state?.platforms[0]?.platform ?? "");
  const [text, setText] = useState("");
  const [prefix, setPrefix] = useState("");
  const save = async () => {
    try {
      const r = await api<{ created: number; skipped?: number }>("POST", "/api/accounts/bulk", { platform, cookiesText: text, labelPrefix: prefix.trim() || "Acc" });
      toast(`Đã import ${r.created} tài khoản${r.skipped ? `, bỏ qua ${r.skipped}` : ""}`); onClose(); await reload();
    } catch (e) { toast((e as Error).message); }
  };
  return (
    <div>
      <Header title="Import hàng loạt" onClose={onClose} />
      <Field label="Nền tảng"><Select value={platform} onChange={(e) => setPlatform(e.target.value)}>{state?.platforms.map((p) => <option key={p.platform} value={p.platform}>{p.label}</option>)}</Select></Field>
      <Field label="Danh sách cookie (mỗi dòng 1 account)"><Textarea className="min-h-40" value={text} onChange={(e) => setText(e.target.value)} placeholder={"c_user=1; xs=abc\nc_user=2; xs=def"} /></Field>
      <Field label="Tiền tố tên"><Input value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="Acc" /></Field>
      <Actions onClose={onClose} onSave={save} saveLabel="Import" />
    </div>
  );
}

function EditAccount({ id, onClose }: { id: string; onClose: () => void }) {
  const { state, reload } = useApp();
  const account = state?.accounts.find((a) => a.id === id);
  const [secrets, setSecrets] = useState<{ cookiePreview?: string[]; extra?: Record<string, unknown>; error?: string } | null>(null);
  const [form, setForm] = useState({ label: account?.label ?? "", note: account?.note ?? "", cookies: "", proxy: account?.proxy ?? "", extra: "" });
  useEffect(() => { api<NonNullable<typeof secrets>>("GET", `/api/accounts/${id}/secrets`).catch((e: Error) => ({ cookiePreview: [], extra: {}, error: e.message })).then(setSecrets); }, [id]);
  if (!account || !secrets) return null;

  const extraRows = Object.entries(secrets.extra ?? {});
  const extraHint = secrets.error ? `Không đọc được extra hiện có: ${secrets.error}` : extraRows.length ? `Đang có: ${extraRows.map(([k, v]) => `${k}=${v}`).join(", ")}. Nhập JSON mới để ghi đè (bỏ trống = giữ nguyên).` : "Chưa có extra. Zalo cần zaloSecretKey (32 ký tự) để mã hoá params ở chế độ server.";
  const save = async () => {
    const body: Record<string, unknown> = {};
    if (form.label.trim()) body.label = form.label.trim();
    if (form.note.trim() !== (account.note ?? "")) body.note = form.note.trim();
    if (form.cookies.trim()) body.cookies = form.cookies.trim();
    if (form.proxy.trim() !== (account.proxy ?? "")) body.proxy = form.proxy.trim();
    if (form.extra.trim()) { try { body.extra = JSON.parse(form.extra.trim()); } catch { return toast("Extra không phải JSON hợp lệ"); } }
    try { await api("PATCH", `/api/accounts/${id}`, body); toast("Đã cập nhật"); onClose(); await reload(); } catch (e) { toast((e as Error).message); }
  };
  return (
    <div>
      <Header title="Sửa tài khoản" onClose={onClose} />
      <Field label="Tên"><Input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} /></Field>
      <Field label="Ghi chú"><Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
      <Field label="Cookie mới (để trống nếu không đổi)"><Textarea value={form.cookies} onChange={(e) => setForm({ ...form, cookies: e.target.value })} placeholder="dán cookie mới để thay thế" /></Field>
      <Field label="Proxy"><Input value={form.proxy} onChange={(e) => setForm({ ...form, proxy: e.target.value })} /></Field>
      <Field label="Extra (JSON) — vd Zalo secretKey, service map">
        <Textarea value={form.extra} onChange={(e) => setForm({ ...form, extra: e.target.value })} placeholder='{"zaloSecretKey":"...","serviceMap":{"friend":"https://friend.chat.zalo.me"}}' />
        <div className="mt-1 text-xs text-muted-foreground">{extraHint}</div>
      </Field>
      <p className="mt-3 font-mono text-xs text-muted-foreground">Cookie hiện có: {(secrets.cookiePreview ?? []).join("; ") || "—"}</p>
      <Actions onClose={onClose} onSave={save} saveLabel="Lưu" />
    </div>
  );
}

interface GroupList { groups: { id: string; name: string; url: string; picture?: string }[]; hasMore?: boolean }

function ChannelDrawer({ id, initialTab = "info", onClose }: { id: string; initialTab?: "info" | "groups"; onClose: () => void }) {
  const { state, reload } = useApp();
  const account = state?.accounts.find((a) => a.id === id);
  const [tab, setTab] = useState(initialTab);
  const [checking, setChecking] = useState(false);
  const [groups, setGroups] = useState<GroupList | { error: string } | "loading" | null>(null);
  const [reads, setReads] = useState(0);
  useEffect(() => {
    if (tab !== "groups" || !account) return;
    let live = true;
    setGroups("loading");
    api<GroupList>("GET", `/api/accounts/${id}/groups${reads ? "" : "?cached=1"}`).then((r) => live && setGroups(r)).catch((e: Error) => live && setGroups({ error: e.message }));
    return () => { live = false; };
  }, [tab, id, reads]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!account) return null;

  const isFb = account.platform === "facebook";
  const check = async () => {
    setChecking(true);
    try {
      const r = await api<{ ok: boolean; error?: string; statusText?: string }>("POST", `/api/accounts/${id}/check`);
      toast(r.ok ? "Đăng nhập còn hiệu lực" : `Kiểm tra thất bại: ${r.error || r.statusText}`);
      await reload();
    } catch (e) { toast((e as Error).message); }
    setChecking(false);
  };
  return (
    <div>
      <div className="mb-3 flex items-center gap-3">
        <AccountAvatar account={account} className="size-14 text-xl" />
        <div><h2 className="m-0 text-base font-semibold">{account.label}</h2><div className="text-muted-foreground">{shortPlatform(account.platform, state?.platforms)} · {STATUS_TEXT[account.status ?? "unknown"] || STATUS_TEXT.unknown}</div></div>
        <Button size="sm" className="ml-auto" disabled={checking} onClick={check}>{checking ? "Đang kiểm tra…" : "Kiểm tra đăng nhập"}</Button>
      </div>
      <div className="mb-3"><Segmented label="Mục" value={tab} onChange={setTab} options={isFb ? [["info", "Thông tin"], ["groups", "Group đã tham gia"]] : [["info", "Thông tin"]]} /></div>
      {tab === "info" ? (
        <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1.5 text-[13px]">
          <dt className="text-muted-foreground">Trạng thái</dt><dd>{account.statusText || STATUS_TEXT[account.status ?? ""] || "—"}</dd>
          <dt className="text-muted-foreground">Cookie</dt><dd>{(account.cookieNames ?? []).length} khoá</dd>
          <dt className="text-muted-foreground">Proxy</dt><dd>{account.proxy ? maskProxy(account.proxy) : "Không dùng"}</dd>
          <dt className="text-muted-foreground">Lần chạy cuối</dt><dd>{account.lastUsedAt ? dateTime(account.lastUsedAt) : "Chưa chạy"}</dd>
        </dl>
      ) : groups === "loading" || !groups ? <div className="py-6 text-center text-muted-foreground">Đang tải danh sách group…</div>
        : "error" in groups ? <div className="rounded-lg bg-destructive-soft px-3 py-2 text-destructive">Không tải được group: {groups.error}</div>
        : !groups.groups.length ? <div className="py-6 text-center text-muted-foreground">Chưa có group nào được đọc.<br /><Button size="sm" className="mt-2" onClick={() => setReads((n) => n + 1)}>Đọc danh sách nhóm</Button></div>
        : (
          <div>
            <p className="mb-2">{groups.groups.length} group{groups.hasMore ? " đầu tiên (khi tải bằng cookie, Facebook chỉ trả trang đầu)" : ""}.</p>
            <div className="grid max-h-72 gap-1.5 overflow-auto sm:grid-cols-2">
              {groups.groups.map((g) => (
                <a key={g.id} href={g.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2.5 rounded-lg border p-2 hover:bg-muted">
                  {g.picture ? <img src={g.picture} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-9 rounded object-cover" /> : <span className="size-9 rounded bg-muted" />}
                  <div className="min-w-0"><div className="truncate font-medium">{g.name}</div><div className="text-xs text-muted-foreground">ID {g.id}</div></div>
                </a>
              ))}
            </div>
          </div>
        )}
      <div className="mt-4 flex justify-end gap-2"><Button size="sm" onClick={() => accountDialog.set({ kind: "edit", id })}>Sửa</Button><Button size="sm" onClick={onClose}>Đóng</Button></div>
    </div>
  );
}
