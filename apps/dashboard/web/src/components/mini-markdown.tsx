import { Fragment } from "react";

/** Renders the two bits of Markdown the AI reports use: `## heading` lines and `**bold**`. Everything else is plain text. */
export function MiniMarkdown({ text }: { text?: string }) {
  return (
    <div className="whitespace-pre-wrap break-words">
      {(text ?? "").split("\n").map((line, i) => {
        const heading = /^## (.+)$/.exec(line);
        if (heading) return <h4 key={i} className="mb-1 mt-2 font-semibold">{bold(heading[1])}</h4>;
        return <Fragment key={i}>{bold(line)}{"\n"}</Fragment>;
      })}
    </div>
  );
}

const bold = (s: string) => s.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part));
