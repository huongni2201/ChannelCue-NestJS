import { useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Badge } from "@/shared/ui/badge";
import { Card } from "@/shared/ui/card";
import { Input, Select } from "@/shared/ui/input";
import { Table, Td, Th } from "@/shared/ui/table";
import { isoDateTime } from "@/dashboard/accounts";

export const levelBadge = (level: string) => <Badge variant={level === "error" ? "error" : level === "warn" ? "warn" : level === "debug" ? "default" : "info"}>{level}</Badge>;

export function LogsTab() {
  const { state } = useApp();
  const [level, setLevel] = useState("");
  const [filter, setFilter] = useState("");
  const q = filter.toLowerCase();
  const list = (state?.logs ?? []).filter((l) => (!level || l.level === level) && (!q || l.message.toLowerCase().includes(q) || (l.scope || "").toLowerCase().includes(q)));
  return (
    <div className="grid gap-3.5">
      <Card className="flex flex-wrap items-center gap-2">
        <Select className="w-40" value={level} onChange={(e) => setLevel(e.target.value)}><option value="">Tất cả mức</option><option value="debug">debug</option><option value="info">info</option><option value="warn">warn</option><option value="error">error</option></Select>
        <Input className="min-w-0 flex-1" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Lọc nội dung hoặc module…" />
        <Badge>{list.length}</Badge>
      </Card>
      <Card className="max-h-[calc(100vh-300px)] overflow-auto p-0">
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
                  {l.meta !== undefined && <pre className="mt-1 max-w-2xl overflow-x-auto rounded bg-muted/50 px-2 py-1 text-[11px] text-muted-foreground">{JSON.stringify(l.meta)}</pre>}
                </Td>
              </tr>
            ))}</tbody>
          </Table>
        ) : <div className="py-6 text-center text-muted-foreground">Không có log</div>}
      </Card>
    </div>
  );
}
