import { useEffect, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Select } from "@/shared/ui/input";
import { Table, Td, Th } from "@/shared/ui/table";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import type { Account } from "@/dashboard/types";
import { cn } from "@/shared/lib/utils";
import { STATUS_PILL, accountDialog, isoDateTime, maskProxy, shortPlatform } from "@/dashboard/accounts";

interface Risk { platform: string; noProxy?: boolean; proxy?: string; accounts: { label: string }[] }

export const StatusPill = ({ account }: { account: Account }) => {
  const [text, cls] = STATUS_PILL[account.status ?? "unknown"] ?? STATUS_PILL.unknown;
  return <span className={cn("rounded-full px-2 py-0.5 text-xs", cls)}>{text}</span>;
};

export function AccountsTab() {
  const { state, reload } = useApp();
  const [platform, setPlatform] = useState("");
  const [risks, setRisks] = useState<Risk[]>([]);
  const [checking, setChecking] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState<string | null>(null);
  const accounts = (state?.accounts ?? []).filter((a) => !platform || a.platform === platform);
  const count = state?.accounts.length ?? 0;
  useEffect(() => { api<{ warnings: Risk[] }>("GET", "/api/accounts/risk").then((r) => setRisks(r.warnings)).catch(() => setRisks([])); }, [count]);

  const check = async (a: Account) => {
    setChecking(a.id);
    try {
      const r = await api<{ ok: boolean; statusText?: string; error?: string }>("POST", `/api/accounts/${a.id}/check`);
      toast(r.ok ? `Check OK: ${r.statusText}` : `Check thất bại: ${r.error || r.statusText}`);
    } catch (e) { toast((e as Error).message); }
    setChecking(null);
    await reload();
  };
  // Mở cửa sổ Chrome riêng của kênh để tự đăng nhập; xong thì server cập nhật cookie, ở đây chỉ chờ kết quả.
  const login = async (a: Account) => {
    setLoggingIn(a.id);
    try {
      const r = await api<{ id: string; message?: string }>("POST", "/api/login-sessions", { accountId: a.id });
      toast(r.message || "Đã mở cửa sổ đăng nhập");
      const end = Date.now() + 11 * 60_000;
      for (;;) {
        await new Promise((ok) => setTimeout(ok, 2000));
        const s = await api<{ status: string; message?: string }>("GET", `/api/login-sessions/${r.id}`);
        if (s.status === "done") { toast(s.message || "Đăng nhập thành công"); break; }
        if (["error", "timeout", "cancelled", "closed"].includes(s.status)) { toast(s.message || "Đăng nhập thất bại"); break; }
        if (Date.now() > end) { toast("Hết thời gian chờ"); break; }
      }
    } catch (e) { toast((e as Error).message); }
    setLoggingIn(null);
    await reload();
  };
  const remove = async (a: Account) => {
    if (!confirm("Xoá tài khoản này?")) return;
    try { await api("DELETE", `/api/accounts/${a.id}`); toast("Đã xoá tài khoản"); } catch (e) { toast((e as Error).message); }
    await reload();
  };

  return (
    <div className="grid gap-3.5">
      <Card className="flex flex-wrap items-center gap-2">
        <Button variant="default" onClick={() => accountDialog.set({ kind: "add" })}>＋ Thêm tài khoản</Button>
        <Button onClick={() => accountDialog.set({ kind: "bulk" })}>⇪ Import hàng loạt</Button>
        <Select className="max-w-[200px]" value={platform} onChange={(e) => setPlatform(e.target.value)}><option value="">Tất cả nền tảng</option>{state?.platforms.map((p) => <option key={p.platform} value={p.platform}>{p.label}</option>)}</Select>
        <span className="ml-auto font-mono text-xs text-muted-foreground">Cookie được lưu cục bộ, chỉ máy này đọc được</span>
      </Card>
      {accounts.length > 0 && risks.length > 0 && (
        <div className="rounded-xl border border-warning bg-warning-soft px-4 py-3">
          <b>Các tài khoản này đang dùng chung một IP, dễ bị nền tảng khoá cùng lúc.</b> Hãy gán mỗi tài khoản một proxy riêng.
          <ul className="mb-0 mt-1 ml-5 list-disc">{risks.map((w, i) => <li key={i}>{shortPlatform(w.platform, state?.platforms)} · {w.noProxy ? "không có proxy" : `cùng proxy ${w.proxy}`}: {w.accounts.map((a) => a.label).join(", ")}</li>)}</ul>
        </div>
      )}
      <Card className="overflow-auto p-0">
        {accounts.length ? (
          <Table>
            <thead><tr><Th>Nền tảng</Th><Th>Tên</Th><Th>Trạng thái</Th><Th>Cookie</Th><Th>Proxy</Th><Th>Lần chạy cuối</Th><Th /></tr></thead>
            <tbody>{accounts.map((a) => (
              <tr key={a.id}>
                <Td><Badge variant="info">{shortPlatform(a.platform, state?.platforms)}</Badge></Td>
                <Td>{a.label}{a.note && <div className="font-mono text-xs text-muted-foreground">{a.note}</div>}</Td>
                <Td><StatusPill account={a} /> {a.statusText && <span className="font-mono text-xs text-muted-foreground">{a.statusText}</span>}</Td>
                <Td className="font-mono text-muted-foreground">{(a.cookieNames ?? []).length} keys</Td>
                <Td className="font-mono text-muted-foreground">{a.proxy ? maskProxy(a.proxy) : "—"}</Td>
                <Td className="font-mono text-muted-foreground">{a.lastUsedAt ? isoDateTime(a.lastUsedAt) : "—"}</Td>
                <Td className="whitespace-nowrap"><Button size="sm" variant="default" disabled={loggingIn === a.id} onClick={() => login(a)}>{loggingIn === a.id ? "Đang chờ…" : "Đăng nhập"}</Button> <Button size="sm" disabled={checking === a.id} onClick={() => check(a)}>{checking === a.id ? "…" : "Check"}</Button> <Button size="sm" onClick={() => accountDialog.set({ kind: "edit", id: a.id })}>Sửa</Button> <Button size="sm" className="text-destructive" onClick={() => remove(a)}>Xoá</Button></Td>
              </tr>
            ))}</tbody>
          </Table>
        ) : <div className="py-6 text-center text-muted-foreground">Chưa có tài khoản nào. Bấm “Thêm tài khoản” hoặc đồng bộ từ extension.</div>}
      </Card>
    </div>
  );
}
