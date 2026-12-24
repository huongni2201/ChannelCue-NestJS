import { useCallback, useState } from "react";
import { get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";
import { Chip } from "@/shared/ui/choice";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Table, Td, Th } from "@/shared/ui/table";

interface PostFunnelRow {
  postUrl: string;
  title: string;
  comments: number;
  replied: number;
  dms: number;
  phones: number;
}

export function PostFunnelPanel() {
  const [days, setDays] = useState(30);
  const load = useCallback(async (signal: AbortSignal) => {
    const rows = await get<PostFunnelRow[]>("/api/inbox/post-report?days=" + days, signal);
    if (!Array.isArray(rows)) throw new Error("Không đọc được báo cáo bài đăng");
    return rows;
  }, [days]);
  const { data: rows = [], loading, error, reload } = useRemote(load);

  return (
    <Card className="mb-3 grid gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h3 className="m-0 text-sm font-semibold">Bài nào ra khách</h3>
          <p className="m-0 text-xs text-muted-foreground">Số bình luận, trả lời tự động, tin nhắn và SĐT thu được theo từng bài trong {days} ngày.</p>
        </div>
        <div className="ml-auto flex gap-1.5" role="group" aria-label="Khoảng thời gian báo cáo">
          {[7, 30, 90].map((d) => (
            <Chip key={d} active={days === d} onClick={() => setDays(d)}>{d} ngày</Chip>
          ))}
        </div>
      </div>

      {error ? (
        <div role="alert">{error} <Button size="sm" onClick={() => void reload()}>Thử lại</Button></div>
      ) : loading ? (
        <div className="text-xs text-muted-foreground">Đang tải…</div>
      ) : rows.length === 0 ? (
        <div className="text-xs text-muted-foreground">Chưa có bài đăng nào.</div>
      ) : (
        <div className="max-h-[260px] overflow-auto rounded-lg border">
          <Table>
            <thead>
              <tr>
                <Th>Bài</Th>
                <Th className="text-right">Bình luận</Th>
                <Th className="text-right">Đã trả lời</Th>
                <Th className="text-right">Đã nhắn</Th>
                <Th className="text-right">SĐT</Th>
                <Th className="text-right">Link</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.postUrl} className="hover:bg-muted/30">
                  <Td className="max-w-[320px] truncate" title={r.title || r.postUrl}>{r.title || r.postUrl}</Td>
                  <Td className="text-right tabular-nums">{r.comments}</Td>
                  <Td className="text-right tabular-nums">{r.replied}</Td>
                  <Td className="text-right tabular-nums">{r.dms}</Td>
                  <Td className="text-right font-semibold tabular-nums">{r.phones}</Td>
                  <Td className="text-right whitespace-nowrap">
                    <a href={r.postUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline hover:opacity-80">Mở bài</a>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </Card>
  );
}
