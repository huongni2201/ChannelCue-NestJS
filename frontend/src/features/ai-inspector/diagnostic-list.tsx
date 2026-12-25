import type { Diagnostic, InspectorTab } from "@shared/ai-inspector";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Icon, type IconName } from "@/shared/ui/icons";
import { cn } from "@/shared/lib/utils";
import { Empty, pageKeyOf } from "./parts";

const SEVERITY: Record<Diagnostic["severity"], { label: string; icon: IconName; badge: "error" | "warn" | "info"; border: string }> = {
  error: { label: "Lỗi", icon: "close", badge: "error", border: "border-l-destructive" },
  warning: { label: "Cảnh báo", icon: "alert", badge: "warn", border: "border-l-warning" },
  info: { label: "Lưu ý", icon: "note", badge: "info", border: "border-l-info" },
};
const RANK = { error: 0, warning: 1, info: 2 };
const CONFIDENCE = { high: "cao", medium: "vừa", low: "thấp" };

interface Links {
  onSegment?: (segmentId: string, callId: string | null) => void;
  onTab?: (tab: InspectorTab, callId: string | null) => void;
  onPage?: (target: string) => void;
}

export function DiagnosticList({ items, onSegment, onTab, onPage }: { items: Diagnostic[] } & Links) {
  if (!items.length) return <Empty>Không có cảnh báo nào. Chỉ những luật có đủ dữ liệu mới được kiểm tra.</Empty>;
  return (
    <ul className="flex flex-col gap-2.5">
      {[...items].sort((a, b) => RANK[a.severity] - RANK[b.severity]).map((d) => {
        const s = SEVERITY[d.severity];
        const path = d.target?.path;
        const tab = d.target?.tab;
        return (
          <li key={d.id} className={cn("rounded-lg border border-l-4 px-3 py-2.5", s.border)}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={s.badge}><Icon name={s.icon} size={12} />{s.label}</Badge>
              <b className="text-[13px]">{d.title}</b>
              <span className="ml-auto text-[11.5px] text-muted-foreground">{d.ruleId} · độ tin cậy {CONFIDENCE[d.confidence]}</span>
            </div>
            <p className="mt-1.5 break-words text-[13px]">{d.description}</p>
            <p className="mt-1 break-words text-[12.5px] text-muted-foreground"><b>Bằng chứng:</b> {d.evidence}</p>
            <p className="mt-1 break-words text-[12.5px] text-muted-foreground"><b>Gợi ý:</b> {d.suggestion}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {onSegment && d.relatedSegmentIds.map((segmentId, i) => (
                <Button key={segmentId} size="sm" onClick={() => onSegment(segmentId, d.callId)}>Xem đoạn prompt{d.relatedSegmentIds.length > 1 ? ` ${i + 1}` : ""}</Button>
              ))}
              {onTab && tab && <Button size="sm" onClick={() => onTab(tab, d.callId)}>Mở tab liên quan</Button>}
              {onPage && path && pageKeyOf(path) && <Button size="sm" onClick={() => onPage(path)}>Mở trang cấu hình</Button>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
