import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox, Input, Select, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api, get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";

export interface CommentRule {
  id: string;
  accountId: string;
  actAs: string;
  keywords: string[];
  replies: string[];
  dm: string;
  hidePhone: boolean;
  postUrls: string[];
  mode: "dry" | "live";
  active: boolean;
  createdAt: string;
}

export interface AutoStep {
  step: "hide" | "reply" | "dm";
  status: "ok" | "dry" | "skipped" | "failed";
  error?: string;
  shot?: string;
}

export interface InboxAuto {
  ruleId: string;
  steps: AutoStep[];
  at: string;
}

interface AccountOption {
  id: string;
  platform: string;
  label: string;
  profileName?: string;
  pageCount?: number | null;
}

interface PageOption {
  id: string;
  name: string;
}

interface RuleForm {
  id?: string;
  accountId: string;
  actAs: string;
  keywords: string;
  replies: string;
  dm: string;
  hidePhone: boolean;
  postUrls: string;
  mode: "dry" | "live";
  active: boolean;
}

const CONFIRM_LIVE = "Đã xem ảnh chạy thử chưa? Bật chạy thật sẽ gửi tin dưới tên Page.";

const STEP_OK: Record<AutoStep["step"], string> = {
  hide: "Đã ẩn",
  reply: "Đã trả lời",
  dm: "Đã nhắn",
};

const STEP_PREFIX: Record<AutoStep["step"], string> = {
  hide: "Ẩn",
  reply: "Trả lời",
  dm: "Nhắn",
};

const STATUS_TEXT: Record<Exclude<AutoStep["status"], "ok">, string> = {
  dry: "Thử",
  skipped: "Bỏ qua",
  failed: "Lỗi",
};

const STATUS_VARIANT: Record<AutoStep["status"], "ok" | "warn" | "default" | "error"> = {
  ok: "ok",
  dry: "warn",
  skipped: "default",
  failed: "error",
};

const shotHref = (p?: string) => (p ? `/shots/${String(p).split(/[\\/]/).pop()}` : "");

/** Chip hiển thị trạng thái từng bước tự xử lý bình luận + link ảnh chụp (nếu có). */
export function AutoStepChips({ auto }: { auto: InboxAuto }) {
  if (!auto?.steps?.length) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {auto.steps.map((s, i) => {
        const label = s.status === "ok" ? STEP_OK[s.step] : `${STEP_PREFIX[s.step]} · ${STATUS_TEXT[s.status]}`;
        const href = shotHref(s.shot);
        return (
          <Badge key={`${s.step}-${i}`} variant={STATUS_VARIANT[s.status]} title={s.error || undefined} className="px-2 py-0 text-[11px]">
            <span>{label}</span>
            {href && (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:opacity-80"
                onClick={(e) => e.stopPropagation()}
              >
                Ảnh
              </a>
            )}
          </Badge>
        );
      })}
    </div>
  );
}

const emptyForm = (accountId: string): RuleForm => ({
  accountId,
  actAs: "",
  keywords: "",
  replies: "",
  dm: "",
  hidePhone: false,
  postUrls: "",
  mode: "dry",
  active: true,
});

const ruleToForm = (r: CommentRule): RuleForm => ({
  id: r.id,
  accountId: r.accountId,
  actAs: r.actAs || "",
  keywords: (r.keywords || []).join(", "),
  replies: (r.replies || []).join("\n"),
  dm: r.dm || "",
  hidePhone: Boolean(r.hidePhone),
  postUrls: (r.postUrls || []).join("\n"),
  mode: r.mode === "live" ? "live" : "dry",
  active: r.active,
});

/** Quản lý luật tự trả lời, nhắn riêng kèm link và ẩn bình luận có SĐT. */
export function CommentRulesPanel() {

  const [pagesByAccount, setPagesByAccount] = useState<Record<string, PageOption[]>>({});

  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<RuleForm | null>(null);

  const loadPages = useCallback(async (accountId: string, fresh = false) => {
    if (!accountId) return;
    try {
      const dest = await api<{ pages?: PageOption[] }>("GET", `/api/accounts/${accountId}/destinations${fresh ? "" : "?cached=1"}`);
      setPagesByAccount((prev) => ({ ...prev, [accountId]: dest.pages ?? [] }));
    } catch {
      setPagesByAccount((prev) => (accountId in prev ? prev : { ...prev, [accountId]: [] }));
    }
  }, []);

  const read = useCallback(async (signal: AbortSignal) => {
    const [rules, accounts] = await Promise.all([
      get<CommentRule[]>("/api/comment-rules", signal),
      get<AccountOption[]>("/api/accounts?platform=facebook", signal),
    ]);
    return { rules, accounts };
  }, []);
  const { data, loading, error, reload: load } = useRemote(read);
  const rules = data?.rules ?? [];
  const accounts = data?.accounts ?? [];
  useEffect(() => {
    for (const id of new Set((data?.rules ?? []).filter(r => r.actAs).map(r => r.accountId))) void loadPages(id);
  }, [data, loadPages]);
  useEffect(() => { if (error) toast(error); }, [error]);

  const formAccountId = form?.accountId || "";
  useEffect(() => {
    if (formAccountId && !(formAccountId in pagesByAccount)) void loadPages(formAccountId);
  }, [formAccountId, pagesByAccount, loadPages]);

  const accountLabel = (id: string) => {
    const a = accounts.find((x) => x.id === id);
    return a ? a.profileName || a.label : id;
  };

  const pageLabel = (accountId: string, actAs: string) => {
    if (!actAs) return "Trang cá nhân";
    const found = (pagesByAccount[accountId] ?? []).find((p) => p.id === actAs);
    return found ? found.name : actAs;
  };

  const openCreate = () => {
    const firstId = accounts[0]?.id || "";
    setForm(emptyForm(firstId));
  };

  const handleModeChange = (next: "dry" | "live") => {
    if (!form) return;
    if (next === "live" && form.mode !== "live" && !window.confirm(CONFIRM_LIVE)) return;
    setForm({ ...form, mode: next });
  };

  const submitForm = async () => {
    if (!form) return;
    setSaving(true);
    try {
      await api<CommentRule>("POST", "/api/comment-rules", {
        ...(form.id ? { id: form.id } : {}),
        accountId: form.accountId,
        actAs: form.actAs,
        keywords: form.keywords.split(/[,\n]+/).map((s) => s.trim()).filter(Boolean),
        replies: form.replies.split(/\n+/).map((s) => s.trim()).filter(Boolean),
        dm: form.dm.trim(),
        hidePhone: form.hidePhone,
        postUrls: form.postUrls.split(/\n+/).map((s) => s.trim()).filter(Boolean),
        mode: form.mode,
        active: form.active,
      });
      toast("Đã lưu luật");
      setForm(null);
      await load();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (r: CommentRule) => {
    try {
      await api<CommentRule>("POST", "/api/comment-rules", { ...r, active: !r.active });
      toast(r.active ? "Đã tắt luật" : "Đã bật luật");
      await load();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const toggleMode = async (r: CommentRule) => {
    const next: "dry" | "live" = r.mode === "live" ? "dry" : "live";
    if (next === "live" && !window.confirm(CONFIRM_LIVE)) return;
    try {
      await api<CommentRule>("POST", "/api/comment-rules", { ...r, mode: next });
      toast(next === "live" ? "Đã chuyển sang chạy thật" : "Đã chuyển về chạy thử");
      await load();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const removeRule = async (r: CommentRule) => {
    if (!window.confirm("Xoá luật tự xử lý bình luận này?")) return;
    try {
      await api("DELETE", `/api/comment-rules/${r.id}`);
      toast("Đã xoá luật");
      if (form?.id === r.id) setForm(null);
      await load();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const formPages = form ? (pagesByAccount[form.accountId] ?? []) : [];
  const missingSelectedPage = Boolean(form?.actAs && !formPages.some((p) => p.id === form.actAs));

  return (
    <Card className="mb-3 grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h3 className="m-0 text-sm font-semibold">Luật tự xử lý bình luận</h3>
          <p className="m-0 text-xs text-muted-foreground">
            Tự trả lời, nhắn riêng kèm link khi khớp từ khoá và ẩn bình luận có SĐT. Luật mới mặc định chạy thử.
          </p>
        </div>
        <Button size="sm" variant="default" className="ml-auto" onClick={openCreate} disabled={!accounts.length && !form}>
          + Thêm luật
        </Button>
      </div>

      {form && (
        <div className="grid gap-3 rounded-lg border bg-background p-3">
          <div className="grid gap-3 md:grid-cols-2">
            <label className="grid gap-1 text-[13px] text-muted-foreground">
              Tài khoản Facebook
              <Select
                aria-label="Tài khoản Facebook"
                className="text-foreground"
                value={form.accountId}
                onChange={(e) => setForm({ ...form, accountId: e.target.value, actAs: "" })}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.profileName || a.label}</option>
                ))}
              </Select>
            </label>
            <label className="grid gap-1 text-[13px] text-muted-foreground">
              Page thực hiện
              <Select
                aria-label="Page thực hiện"
                className="text-foreground"
                value={form.actAs}
                onChange={(e) => setForm({ ...form, actAs: e.target.value })}
              >
                <option value="">Trang cá nhân</option>
                {missingSelectedPage && <option value={form.actAs}>{form.actAs}</option>}
                {formPages.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </Select>
              {!formPages.length && <Button size="sm" variant="ghost" type="button" onClick={() => void loadPages(form.accountId, true)}>Đọc danh sách Page</Button>}
            </label>
          </div>

          <label className="grid gap-1 text-[13px] text-muted-foreground">
            Từ khoá (cách nhau bằng dấu phẩy)
            <Input
              aria-label="Từ khoá"
              className="text-foreground"
              value={form.keywords}
              onChange={(e) => setForm({ ...form, keywords: e.target.value })}
              placeholder="vd: link, giá, mua, ib"
            />
          </label>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="grid gap-1 text-[13px] text-muted-foreground">
              Câu trả lời bình luận (mỗi dòng một mẫu)
              <Textarea
                aria-label="Câu trả lời bình luận"
                rows={3}
                className="min-h-[76px] text-foreground"
                value={form.replies}
                onChange={(e) => setForm({ ...form, replies: e.target.value })}
                placeholder={"Mình nhắn tin gửi link cho bạn rồi nha\nCheck tin nhắn giúp mình nhé"}
              />
            </label>
            <label className="grid gap-1 text-[13px] text-muted-foreground">
              Tin nhắn riêng (tối đa 1000 ký tự)
              <Textarea
                aria-label="Tin nhắn riêng"
                rows={3}
                className="min-h-[76px] text-foreground"
                value={form.dm}
                onChange={(e) => setForm({ ...form, dm: e.target.value })}
                placeholder="Link sản phẩm ưu đãi: https://…"
              />
            </label>
          </div>

          <label className="grid gap-1 text-[13px] text-muted-foreground">
            Link bài cụ thể (không bắt buộc, mỗi dòng một link — để trống = mọi bài được quét)
            <Textarea
              aria-label="Link bài cụ thể"
              rows={2}
              className="min-h-[60px] text-foreground"
              value={form.postUrls}
              onChange={(e) => setForm({ ...form, postUrls: e.target.value })}
              placeholder="https://www.facebook.com/…"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Checkbox
              checked={form.hidePhone}
              onChange={(e) => setForm({ ...form, hidePhone: e.target.checked })}
            >
              Ẩn bình luận có SĐT
            </Checkbox>

            <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
              Chế độ
              <Select
                aria-label="Chế độ luật"
                className="w-auto text-foreground"
                value={form.mode}
                onChange={(e) => handleModeChange(e.target.value === "live" ? "live" : "dry")}
              >
                <option value="dry">Chạy thử</option>
                <option value="live">Đang chạy thật</option>
              </Select>
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setForm(null)}>Huỷ</Button>
            <Button size="sm" variant="default" disabled={saving || !form.accountId} onClick={submitForm}>
              {saving ? "Đang lưu…" : "Lưu luật"}
            </Button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="text-xs text-muted-foreground">Đang tải luật…</div>
      ) : rules.length === 0 ? (
        <div className="text-xs text-muted-foreground">
          {accounts.length ? "Chưa có luật nào. Bấm \"+ Thêm luật\" để tạo luật đầu tiên." : "Chưa có tài khoản Facebook."}
        </div>
      ) : (
        <div className="grid gap-2 md:grid-cols-2">
          {rules.map((r) => (
            <Card key={r.id} className="grid gap-2 p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <strong className="text-[13px]">{accountLabel(r.accountId)}</strong>
                <span className="text-xs text-muted-foreground">· {pageLabel(r.accountId, r.actAs)}</span>
                <Badge variant={r.mode === "live" ? "ok" : "warn"}>
                  {r.mode === "live" ? "Đang chạy thật" : "Chạy thử"}
                </Badge>
                {!r.active && <Badge variant="default">Đang tắt</Badge>}
              </div>

              <div className="text-xs text-muted-foreground">
                <div>
                  <span className="font-medium text-foreground">Từ khoá:</span>{" "}
                  {r.keywords.length ? r.keywords.join(", ") : "(chỉ ẩn SĐT)"}
                  {r.hidePhone && " · Ẩn SĐT"}
                </div>
                {!!r.postUrls.length && <div>Áp dụng cho {r.postUrls.length} bài cụ thể</div>}
              </div>

              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant={r.active ? "outline" : "default"} onClick={() => toggleActive(r)}>
                  {r.active ? "Tắt" : "Bật"}
                </Button>
                <Button size="sm" variant="outline" onClick={() => toggleMode(r)}>
                  {r.mode === "live" ? "Về chạy thử" : "Chạy thật"}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setForm(ruleToForm(r))}>Sửa</Button>
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => removeRule(r)}>Xoá</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </Card>
  );
}
