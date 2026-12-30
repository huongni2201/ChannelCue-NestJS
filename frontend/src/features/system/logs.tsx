import { useCallback, useState } from "react";
import { get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";
import { LoadFailed } from "@/shared/ui/load-failed";
import { Badge } from "@/shared/ui/badge";
import { Card } from "@/shared/ui/card";
import { Input, Select } from "@/shared/ui/input";
import { Table, Td, Th } from "@/shared/ui/table";
import { isoDateTime } from "@/dashboard/accounts";
import { activityText } from "@/shared/lib/activity-text";
import type { Activity } from "@shared/activity";

interface LogLine { id: string; at: string; level: string; scope?: string; message: string; meta?: unknown }

const LEVELS: Record<string, string> = { debug: "Gỡ lỗi", info: "Thông tin", warn: "Cảnh báo", error: "Lỗi" };
export const levelBadge = (level: string) => <Badge variant={level === "error" ? "error" : level === "warn" ? "warn" : level === "debug" ? "default" : "info"}>{LEVELS[level] ?? level}</Badge>;

export function LogsTab() {
  // Trang Nhật ký đọc đủ số log đã lưu, không chỉ phần kèm theo trạng thái chung.
  const read = useCallback((signal: AbortSignal) => get<LogLine[]>("/api/logs?limit=500", signal), []);
  const { data: logs = [], error, reload } = useRemote(read, 5000);
  const readLive = useCallback((signal: AbortSignal) => get<Activity[]>("/api/activities", signal), []);
  const { data: live = [] } = useRemote(readLive, 3000);
  const [level, setLevel] = useState("");
  const [filter, setFilter] = useState("");
  const q = filter.toLowerCase();
  const list = logs.filter((l) => (!level || l.level === level) && (!q || l.message.toLowerCase().includes(q) || (l.scope || "").toLowerCase().includes(q) || JSON.stringify(l.meta ?? "").toLowerCase().includes(q)));
  return (
    <div className="grid gap-3.5">
      {error && <LoadFailed error={error} retry={reload} />}
      {live.length > 0 && (
        <Card className="grid gap-1">
          <b className="text-sm">Đang chạy</b>
          {live.map((a) => (
            <button key={a.run} type="button" className="cursor-pointer text-left text-sm hover:underline" onClick={() => setFilter(a.ref)}>
              {a.title} · <span className="text-warning">{activityText(a)}</span>
            </button>
          ))}
        </Card>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Mức" className="w-40" value={level} onChange={(e) => setLevel(e.target.value)}><option value="">Tất cả mức</option>{Object.entries(LEVELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select>
        <Input type="search" aria-label="Lọc nhật ký" className="min-w-0 flex-1" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Lọc nội dung, module hoặc mã việc…" />
        <span className="text-xs text-muted-foreground">{list.length} dòng</span>
      </div>
      <Card className="max-h-[calc(100vh-200px)] overflow-auto p-0">
        {list.length ? (
          <Table>
            <thead><tr><Th>Thời gian</Th><Th>Mức</Th><Th>Nguồn</Th><Th>Nội dung</Th></tr></thead>
            <tbody>{list.map((l) => (
              <tr key={l.id}>
                <Td className="whitespace-nowrap font-mono text-muted-foreground">{isoDateTime(l.at)}</Td>
                <Td>{levelBadge(l.level)}</Td>
                <Td className="whitespace-nowrap font-mono text-xs text-muted-foreground">{l.scope || "core"}</Td>
                <Td className="break-words">
                  <div>{l.message}</div>
                  {l.meta !== undefined && <pre className="mt-1 max-w-2xl whitespace-pre-wrap break-all rounded bg-muted/50 px-2 py-1 text-[11px] text-muted-foreground">{JSON.stringify(l.meta)}</pre>}
                </Td>
              </tr>
            ))}</tbody>
          </Table>
        ) : <div className="py-6 text-center text-muted-foreground">{logs.length ? "Không có dòng nào khớp bộ lọc." : "Chưa có nhật ký."}</div>}
      </Card>
    </div>
  );
}
