import { useState } from "react";

export interface EmbedSpec {
  src: string;
}

/** An iframe whose `src` is set the first time it is shown, then kept mounted. */
export function EmbedFrame({ spec, title, visible }: { spec: EmbedSpec; title: string; visible: boolean }) {
  const [opened, setOpened] = useState(visible);
  if (visible && !opened) setOpened(true);
  return <iframe title={title} src={opened ? spec.src : undefined} hidden={!visible} className="size-full border-0" />;
}
