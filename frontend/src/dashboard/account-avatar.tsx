import { useState } from "react";
import type { Account } from "@/dashboard/types";
import { cn } from "@/shared/lib/utils";

const RING: Record<string, string> = { facebook: "var(--fb)", tiktok: "var(--tiktok)", zalo: "var(--zalo)", instagram: "var(--ig)" };
const DOT: Record<string, string> = { ok: "bg-success", bad: "bg-destructive", blocked: "bg-warning" };

/** Round avatar with a platform-coloured ring and a status dot. Falls back to the initial when the picture fails to load. */
export function AccountAvatar({ account, className }: { account: Account; className?: string }) {
  const [broken, setBroken] = useState(false);
  const ring = RING[account.platform] ?? "var(--primary)";
  return (
    <span
      className={cn("relative grid size-9 flex-none place-items-center rounded-full text-sm font-semibold", className)}
      style={{ color: ring, background: `color-mix(in srgb, ${ring} 12%, var(--card))`, boxShadow: `0 0 0 2px var(--card), 0 0 0 3.5px ${ring}` }}
    >
      {(account.label || "?").trim().charAt(0).toUpperCase()}
      {account.picture && !broken && <img src={account.picture} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="absolute inset-0 size-full rounded-full object-cover" />}
      <span className={cn("absolute -bottom-px -right-px size-2.5 rounded-full border-2 border-card bg-muted-foreground", account.status && DOT[account.status])} />
    </span>
  );
}
