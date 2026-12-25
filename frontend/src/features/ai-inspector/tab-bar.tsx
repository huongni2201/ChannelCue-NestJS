// 11 tab xếp theo nhóm: cột dọc trên màn rộng (tablist đúng chuẩn bàn phím), ô chọn trên màn hẹp.
import type { KeyboardEvent } from "react";
import type { InspectorTab } from "@shared/ai-inspector";
import { Select } from "@/shared/ui/input";
import { cn } from "@/shared/lib/utils";

const GROUPS: [title: string, tabs: [InspectorTab, string][]][] = [
  ["Tóm tắt", [["overview", "Tổng quan"], ["diagnostics", "Chẩn đoán"]]],
  ["Đầu vào", [["prompt", "Prompt"], ["messages", "Messages"], ["request", "Request"]]],
  ["Ngữ cảnh", [["knowledge", "Kiến thức"], ["external", "Dữ liệu ngoài"], ["memory", "Bộ nhớ"], ["tools", "Công cụ"]]],
  ["Đầu ra", [["response", "Response"], ["tokens", "Token"]]],
];
const ORDER = GROUPS.flatMap(([, tabs]) => tabs.map(([key]) => key));

export const tabId = (tab: InspectorTab) => `inspector-tab-${tab}`;
export const PANEL_ID = "inspector-panel";

export function TabBar({ tab, onChange, counts }: { tab: InspectorTab; onChange: (tab: InspectorTab) => void; counts: Partial<Record<InspectorTab, number>> }) {
  const move = (event: KeyboardEvent) => {
    const at = ORDER.indexOf(tab);
    const next = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: ORDER.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const key = ORDER[(next + ORDER.length) % ORDER.length];
    onChange(key);
    document.getElementById(tabId(key))?.focus();
  };
  const label = (key: InspectorTab, text: string) => counts[key] ? `${text} (${counts[key]})` : text;
  return (
    <>
      <div className="border-b px-4 py-2 md:hidden">
        <Select aria-label="Mục xem" value={tab} onChange={(e) => onChange(e.target.value as InspectorTab)}>
          {GROUPS.map(([title, tabs]) => <optgroup key={title} label={title}>{tabs.map(([key, text]) => <option key={key} value={key}>{label(key, text)}</option>)}</optgroup>)}
        </Select>
      </div>
      <div role="tablist" aria-label="Mục kiểm tra" aria-orientation="vertical" onKeyDown={move} className="hidden w-40 flex-none overflow-y-auto border-r bg-muted-soft px-2 py-3 md:block">
        {GROUPS.map(([title, tabs]) => (
          <div key={title} role="presentation" className="mb-3">
            <div aria-hidden="true" className="px-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</div>
            {tabs.map(([key, text]) => (
              <button key={key} type="button" role="tab" id={tabId(key)} aria-selected={key === tab} aria-controls={PANEL_ID} tabIndex={key === tab ? 0 : -1}
                onClick={() => onChange(key)}
                className={cn("block w-full cursor-pointer rounded-lg px-2 py-1.5 text-left text-[13px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                  key === tab && "bg-card font-semibold text-accent shadow-xs hover:bg-card hover:text-accent")}>
                {label(key, text)}
              </button>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
