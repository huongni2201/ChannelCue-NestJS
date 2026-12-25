import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/shared/ui/button";
import { Checkbox, Input } from "@/shared/ui/input";
import { cn } from "@/shared/lib/utils";
import { CopyButton } from "./parts";
import { jsonMatches } from "./request";

const PAGE = 100;
const LONG_TEXT = 600;
const AUTO_OPEN_DEPTH = 2;

interface NodeProps { name: string | null; value: unknown; path: string; depth: number; matches: Set<string> }

const Key = ({ name }: { name: string | null }) => name === null ? null : <span className="text-accent">{name}: </span>;

function Leaf({ name, value, matched }: { name: string | null; value: unknown; matched: boolean }) {
  const [all, setAll] = useState(false);
  const text = typeof value === "string" ? value : String(value);
  const long = text.length > LONG_TEXT && !all && !matched;
  return (
    <div className={cn(matched && "rounded bg-note")}>
      <Key name={name} />
      <span className={cn(typeof value === "string" ? "text-foreground" : "text-info")}>{typeof value === "string" ? `"${long ? text.slice(0, LONG_TEXT) : text}"` : text}</span>
      {long && <button type="button" className="ml-1 cursor-pointer underline" onClick={() => setAll(true)}>…xem hết ({text.length.toLocaleString("vi-VN")} ký tự)</button>}
    </div>
  );
}

// Con chỉ được dựng khi nút mở, nên payload lớn không tốn gì khi đang gập.
function Node({ name, value, path, depth, matches }: NodeProps) {
  const [toggled, setToggled] = useState<boolean | null>(null);
  const [limit, setLimit] = useState(PAGE);
  if (value === null || typeof value !== "object") {
    // Chỉ tô lá khớp; khoá cha khớp đã được mở sẵn.
    return <Leaf name={name} value={value} matched={matches.has(path)} />;
  }
  const isArray = Array.isArray(value);
  const entries = Object.entries(value);
  const open = toggled ?? (depth < AUTO_OPEN_DEPTH || matches.has(path));
  const summary = isArray ? `[${entries.length}]` : `{${entries.length}}`;
  if (!entries.length) return <div><Key name={name} />{isArray ? "[]" : "{}"}</div>;
  const shown = entries.filter(([k], i) => i < limit || matches.has(`${path}.${k}`));
  return (
    <div>
      <button type="button" aria-expanded={open} className="cursor-pointer text-left hover:underline" onClick={() => setToggled(!open)}>
        <span aria-hidden="true" className="inline-block w-3.5">{open ? "▾" : "▸"}</span><Key name={name} /><span className="text-muted-foreground">{summary}</span>
      </button>
      {open && (
        <div className="ml-1.5 border-l pl-3">
          {shown.map(([k, v]) => <Node key={k} name={k} value={v} path={`${path}.${k}`} depth={depth + 1} matches={matches} />)}
          {shown.length < entries.length && <Button size="sm" variant="ghost" onClick={() => setLimit(limit + PAGE)}>Hiện thêm {Math.min(PAGE, entries.length - shown.length)} / còn {entries.length - shown.length}</Button>}
        </div>
      )}
    </div>
  );
}

/** Cây JSON gập được, có tìm kiếm, xuống dòng, sao chép. */
export function JsonView({ value, label = "Dữ liệu JSON", actions }: { value: unknown; label?: string; actions?: ReactNode }) {
  const [query, setQuery] = useState("");
  const [wrap, setWrap] = useState(true);
  const matches = useMemo(() => jsonMatches(value, query), [value, query]);
  return (
    <div className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Input type="search" className="w-auto min-w-0 flex-1" aria-label={`Tìm trong ${label}`} placeholder="Tìm trong JSON" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Checkbox checked={wrap} onChange={(e) => setWrap(e.target.checked)}>Xuống dòng</Checkbox>
        <CopyButton text={() => JSON.stringify(value, null, 2)} label="Sao chép JSON" />
        {actions}
      </div>
      {query.trim() !== "" && <p role="status" className="mb-1 text-[12px] text-muted-foreground">{matches.size ? "Đã mở các nhánh khớp." : "Không tìm thấy."}</p>}
      <div role="group" aria-label={label} className={cn("max-h-[60vh] overflow-auto rounded-lg border bg-muted-soft px-3 py-2 font-mono text-[12px] leading-relaxed",
        wrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre")}>
        <Node key={query} name={null} value={value} path="$" depth={0} matches={matches} />
      </div>
    </div>
  );
}
