import { useState } from "react";

export interface EmbedSpec {
  src: string;
  /** CSS injected into the (same-origin) page to hide its own chrome. */
  css?: string;
  /** Keep the embedded app on this hash route. */
  hash?: string;
}

/** An iframe whose `src` is set the first time it is shown, then kept mounted. */
export function EmbedFrame({ spec, title, visible }: { spec: EmbedSpec; title: string; visible: boolean }) {
  const [opened, setOpened] = useState(visible);
  if (visible && !opened) setOpened(true);
  const onLoad = (e: React.SyntheticEvent<HTMLIFrameElement>) => {
    try {
      const win = e.currentTarget.contentWindow!;
      if (spec.css) { const style = win.document.createElement("style"); style.textContent = spec.css; win.document.head.append(style); }
      if (spec.hash) {
        const keep = () => { if (win.location.hash !== spec.hash) win.location.hash = spec.hash!; };
        keep(); win.addEventListener("hashchange", keep);
      }
    } catch { /* cross-origin: nothing to adjust */ }
  };
  return <iframe title={title} src={opened ? spec.src : undefined} hidden={!visible} onLoad={onLoad} className="size-full border-0" />;
}
