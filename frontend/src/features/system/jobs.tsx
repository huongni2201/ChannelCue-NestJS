import { useCallback } from "react";
import type { QueueItem } from "@shared/publish-queue";
import { get } from "@/dashboard/api";
import { isoDateTime } from "@/dashboard/accounts";
import { useRemote } from "@/shared/lib/use-remote";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Table, Td, Th } from "@/shared/ui/table";

const STATE = { queued: "Chờ tới lượt", scheduled: "Hẹn giờ", limited: "Chờ hạn mức" } as const;

export function JobsTab() {
  const load = useCallback((signal: AbortSignal) => get<{ items: QueueItem[] }>("/api/queue", signal), []);
  const { data, error, reload } = useRemote(load, 5000);
  const items = data?.items;

  return (
    <div className="grid gap-3.5">
      <Card className="flex flex-wrap items-center gap-3">
        <Badge>{items?.length ?? "…"} nơi đang chờ đăng</Badge>
        <span className="ml-auto text-xs text-muted-foreground">Nơi đang đăng không tính. Sửa giờ hoặc huỷ ở Lịch đăng.</span>
      </Card>
      {error && <Card className="flex items-center gap-3 text-destructive">{error}<Button size="sm" onClick={reload}>Thử lại</Button></Card>}
      <Card className="overflow-auto p-0">
        {items?.length ? (
          <Table>
            <thead><tr><Th>Nơi đăng</Th><Th>Nội dung</Th><Th>Tài khoản</Th><Th>Trạng thái</Th></tr></thead>
            <tbody>{items.map((item) => (
              <tr key={`${item.postId}:${item.account}:${item.target}`}>
                <Td><b>{item.target}</b></Td>
                <Td className="max-w-80 truncate text-muted-foreground">{item.content || "(bài chỉ có ảnh)"}</Td>
                <Td>{item.account}</Td>
                <Td>
                  <Badge variant={item.state === "limited" ? "warn" : undefined}>{STATE[item.state]}</Badge>
                  {item.at && <div className="mt-1 font-mono text-xs text-muted-foreground">{item.state === "limited" ? "thử lại " : ""}{isoDateTime(item.at)}</div>}
                </Td>
              </tr>
            ))}</tbody>
          </Table>
        ) : <div className="py-6 text-center text-muted-foreground">{items ? "Không có nơi nào đang chờ đăng." : "Đang tải…"}</div>}
      </Card>
    </div>
  );
}
