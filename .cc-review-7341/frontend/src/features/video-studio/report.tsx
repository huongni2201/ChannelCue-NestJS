import type { ReactNode } from "react";
import type { Video } from "./api";

/** `**bold**`, `[label](https://...)` links, and `[n]` source markers; [n] links to the n-th video of the result list. No innerHTML anywhere. */
function inline(text: string, videos: Video[]): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /\*\*(.+?)\*\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g;
  let last = 0, match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match.index > last) out.push(text.slice(last, match.index));
    if (match[1] !== undefined) out.push(<strong key={match.index}>{match[1]}</strong>);
    else if (match[2] !== undefined && match[3] !== undefined) {
      out.push(
        <a key={match.index} href={match[3]} target="_blank" rel="noopener noreferrer">
          {match[2]}
        </a>,
      );
    } else out.push(<sup key={match.index}>{match[4].split(",").map((s) => +s).map((n) => {
      const link = videos[n - 1]?.link;
      return link && /^https?:\/\//.test(link)
        ? <a key={n} href={`#ref-video-${n}`} title={`Xem video tham khảo [${n}]`} onClick={(e) => {
            const target = document.getElementById(`ref-video-${n}`);
            if (target) {
              e.preventDefault();
              target.scrollIntoView({ behavior: "smooth", block: "center" });
              target.classList.add("refHighlight");
              setTimeout(() => target.classList.remove("refHighlight"), 1800);
            }
          }}>[{n}]</a>
        : `[${n}]`;
    })}</sup>);
    last = pattern.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const splitRow = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());

/** Small Markdown subset for the AI report: headings, lists, tables, bold. List items without a source are flagged "(chưa kiểm)". */
export function Report({ markdown, videos }: { markdown: string; videos: Video[] }) {
  const lines = markdown.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0, list: { ordered: boolean; items: string[] } | null = null;
  const flushList = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(
      <Tag key={blocks.length}>
        {list.items.map((item, k) => (
          <li key={k}>
            {inline(item, videos)}
            {!videos.length || /\[\d+[\],]|theo tài liệu/.test(item) ? null : <> <span className="unverified">(chưa kiểm)</span></>}
          </li>
        ))}
      </Tag>,
    );
    list = null;
  };
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*\|/.test(line)) {
      flushList();
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(splitRow(lines[i]));
        i++;
      }
      const [header, ...bodyRows] = rows;
      blocks.push(
        <div className="tableWrap" key={blocks.length}>
          <table>
            {header && (
              <thead>
                <tr>{header.map((cell, c) => <th scope="col" key={c}>{inline(cell, videos)}</th>)}</tr>
              </thead>
            )}
            <tbody>
              {bodyRows.map((row, r) => (
                <tr key={r}>{row.map((cell, c) => <td key={c}>{inline(cell, videos)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    let m: RegExpExecArray | null;
    if ((m = /^(#{1,4})\s+(.*)/.exec(line))) {
      flushList();
      const Heading = `h${Math.min(4, m[1].length + 1)}` as "h2" | "h3" | "h4";
      blocks.push(<Heading key={blocks.length}>{inline(m[2], videos)}</Heading>);
    } else if ((m = /^\s*(?:[-*]|(\d+)\.)\s+(.*)/.exec(line))) {
      const ordered = !!m[1];
      if (list && list.ordered !== ordered) flushList();
      list ||= { ordered, items: [] };
      list.items.push(m[2]);
    } else if (line.trim()) {
      flushList();
      blocks.push(<p key={blocks.length}>{inline(line, videos)}</p>);
    } else {
      flushList();
    }
    i++;
  }
  flushList();
  return <>{blocks}</>;
}
