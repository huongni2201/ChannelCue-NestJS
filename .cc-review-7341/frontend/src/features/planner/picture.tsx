import { useState } from "react";
import { cn } from "@/shared/lib/utils";

/** Avatar image that falls back to the first letter when missing or broken. */
export function Picture({ src, name, round, className }: { src?: string; name?: string; round?: boolean; className?: string }) {
  const [broken, setBroken] = useState(false);
  const cls = cn("grid size-8 flex-none place-items-center overflow-hidden bg-muted text-xs font-semibold text-muted-foreground", round ? "rounded-full" : "rounded-lg", className);
  return src && !broken
    ? <img className={cn(cls, "object-cover")} src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
    : <span className={cls}>{(name || "?")[0] || "?"}</span>;
}
