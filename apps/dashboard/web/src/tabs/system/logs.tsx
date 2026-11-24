import { useState } from "react";
import { useApp } from "@/app-context";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { isoDateTime } from "./common";

export const levelBadge = (level: string) => <Badge variant={level === "error" ? "error" : level === "warn" ? "warn" : "info"}>{level}</Badge>;

export function LogsTab() {
  const { state } = useApp();
  const [level, setLevel] = useState("");
  const [filter, setFilter] = useState("");
  const list = (state?.logs ?? []).filter((l) => (!level || l.level === level) && (!filter || l.message.toLowerCase().includes(filter.toLowerCase())));
  return (
    <div className="grid gap-3.5">
      <Card className="flex flex-wrap items-center gap-2">
        <Select className="w-40" value={level} onChange={(e) => setLevel(e.target.value)}><option value="">Tất cả mức</option><option value="info">info</option><option value="warn">warn</option><option value="error">error</option></Select>
        <Input className="min-w-0 flex-1" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Lọc nội dung…" />
        <Badge>{list.length}</Badge>
      </Card>
      <Card className="max-h-[calc(100vh-300px)] overflow-auto p-0">
        {list.length ? (
          <Table>
            <thead><tr><Th>Thời gian</Th><Th>Mức</Th><Th>Nội dung</Th></tr></thead>
            <tbody>{list.map((l) => <tr key={l.id}><Td className="whitespace-nowrap font-mono text-muted-foreground">{isoDateTime(l.at)}</Td><Td>{levelBadge(l.level)}</Td><Td className="break-words">{l.message}</Td></tr>)}</tbody>
          </Table>
        ) : <div className="py-6 text-center text-muted-foreground">Không có log</div>}
      </Card>
    </div>
  );
}
