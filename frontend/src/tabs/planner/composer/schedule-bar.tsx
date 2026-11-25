import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toLocalInput } from "../post-model";

const QUICK: [string, () => Date][] = [
  ["+1 giờ", () => { const d = new Date(); d.setHours(d.getHours() + 1, d.getMinutes(), 0, 0); return d; }],
  ["Tối nay 20:00", () => { const d = new Date(); d.setHours(20, 0, 0, 0); if (d < new Date()) d.setDate(d.getDate() + 1); return d; }],
  ["Sáng mai 8:00", () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); return d; }],
];

/** Footer shared by every platform: pick a time, then the platform's own action buttons. */
export function ScheduleBar({ at, setAt, children }: { at: string; setAt: (v: string) => void; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-t pt-3">
      <Input type="datetime-local" aria-label="Giờ đăng" className="w-auto" value={at} onChange={(e) => setAt(e.target.value)} />
      {QUICK.map(([label, when]) => <Button key={label} size="sm" variant="ghost" onClick={() => setAt(toLocalInput(when()))}>{label}</Button>)}
      <div className="ml-auto flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}
