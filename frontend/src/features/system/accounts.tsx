import { useEffect, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Icon } from "@/shared/ui/icons";
import { Select } from "@/shared/ui/input";
import { Table, Td, Th } from "@/shared/ui/table";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import type { Account } from "@/dashboard/types";
import { cn } from "@/shared/lib/utils";
import { dateTime } from "@/shared/lib/time";
import { STATUS_PILL, accountDialog, browserLogin, maskProxy, shortPlatform } from "@/dashboard/accounts";

interface Risk { platform: string; noProxy?: boolean; proxy?: string; accounts: { label: string }[] }

export const StatusPill = ({ account }: { account: Account }) => {
  const [text, cls] = STATUS_PILL[account.status ?? "unknown"] ?? STATUS_PILL.unknown;
  return <span className={cn("whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", cls)}>{text}</span>;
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
      toast(r.ok ? `Tài khoản hoạt động: ${r.statusText}` : `Kiểm tra thất bại: ${r.error || r.statusText}`);
    } catch (e) { toast((e as Error).message); }
    setChecking(null);
    await reload();
  };
  // Mở cửa sổ Chrome riêng của kênh để tự đăng nhập; xong thì server cập nhật cookie, ở đây chỉ chờ kết quả.
  const login = async (a: Account) => {
    if (loggingIn) return;
    setLoggingIn(a.id);
    try {
      toast((await browserLogin({ accountId: a.id }, toast)).message);
    } catch (e) { toast((e as Error).message); }
    setLoggingIn(null);
    await reload();
  };
  const openBrowser = async (a: Account) => {
    try { toast((await api<{ message: string }>("POST", `/api/accounts/${a.id}/open-browser`)).message); }
    catch (e) { toast((e as Error).message); }
  };
  const remove = async (a: Account) => {
    if (!confirm(`Xoá tài khoản "${a.label}"? Đăng nhập đã lưu sẽ mất, bài đã hẹn cho tài khoản này chuyển về nháp.`)) return;
    try {
      const { drafted } = await api<{ drafted: number }>("DELETE", `/api/accounts/${a.id}`);
      toast(drafted ? `Đã xoá tài khoản. ${drafted} bài hẹn chuyển về nháp.` : "Đã xoá tài khoản");
    } catch (e) { toast((e as Error).message); }
    await reload();
  };

  return (
    <div className="grid gap-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="default" onClick={() => accountDialog.set({ kind: "add" })}><Icon name="plus" size={15} />Thêm tài khoản</Button>
        <Button onClick={() => accountDialog.set({ kind: "bulk" })}><Icon name="upload" size={15} />Nhập hàng loạt</Button>
        <Select aria-label="Lọc theo nền tảng" className="max-w-[200px]" value={platform} onChange={(e) => setPlatform(e.target.value)}><option value="">Tất cả nền tảng</option>{state?.platforms.map((p) => <option key={p.platform} value={p.platform}>{p.label}</option>)}</Select>
        <span className="text-xs text-muted-foreground md:ml-auto">Cookie chỉ lưu trên máy này.</span>
      </div>
      {accounts.length > 0 && risks.length > 0 && (
        <Alert className="my-0">
          <b>Các tài khoản này đang dùng chung một IP, dễ bị nền tảng khoá cùng lúc.</b> Hãy gán mỗi tài khoản một proxy riêng.
          <ul className="mb-0 mt-1 ml-5 list-disc">{risks.map((w, i) => <li key={i}>{shortPlatform(w.platform, state?.platforms)} · {w.noProxy ? "không có proxy" : `cùng proxy ${w.proxy}`}: {w.accounts.map((a) => a.label).join(", ")}</li>)}</ul>
        </Alert>
      )}
      <Card className="overflow-auto p-0">
        {accounts.length ? (
          <Table>
            <thead><tr><Th>Nền tảng</Th><Th>Tên</Th><Th>Trạng thái</Th><Th>Cookie</Th><Th>Proxy</Th><Th>Lần chạy cuối</Th><Th /></tr></thead>
            <tbody>{accounts.map((a) => (
              <tr key={a.id}>
                <Td>{shortPlatform(a.platform, state?.platforms)}</Td>
                <Td className="font-medium">{a.label}{a.note && <div className="text-xs font-normal text-muted-foreground">{a.note}</div>}</Td>
                <Td><StatusPill account={a} /> {a.statusText && a.statusText !== STATUS_PILL[a.status ?? "unknown"]?.[0] && <span className="text-xs text-muted-foreground">{a.statusText}</span>}</Td>
                <Td className="whitespace-nowrap text-muted-foreground">{a.cookieNames?.length ? `${a.cookieNames.length} mục` : "Chưa có"}</Td>
                <Td className="font-mono text-muted-foreground">{a.proxy ? maskProxy(a.proxy) : "—"}</Td>
                <Td className="whitespace-nowrap text-muted-foreground">{dateTime(a.lastUsedAt)}</Td>
                <Td className="whitespace-nowrap"><Button size="sm" variant={a.status === "ok" ? "outline" : "default"} disabled={loggingIn !== null} onClick={() => login(a)}>{loggingIn === a.id ? "Đang chờ…" : "Đăng nhập"}</Button> <Button size="sm" variant="outline" disabled={loggingIn === a.id} onClick={() => openBrowser(a)}>Mở trình duyệt</Button> <Button size="sm" disabled={checking === a.id} onClick={() => check(a)}>{checking === a.id ? "Đang kiểm…" : "Kiểm tra"}</Button> <Button size="sm" onClick={() => accountDialog.set({ kind: "edit", id: a.id })}>Sửa</Button> <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => remove(a)}>Xoá</Button></Td>
              </tr>
            ))}</tbody>
          </Table>
        ) : <div className="py-6 text-center text-muted-foreground">Chưa có tài khoản nào. Bấm “Thêm tài khoản” để đăng nhập ngay trong app.</div>}
      </Card>
    </div>
  );
}
