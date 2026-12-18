import { useId, useState } from "react";
import type { Account } from "@/dashboard/types";
import { cn } from "@/shared/lib/utils";

const RING: Record<string, string> = {
  facebook: "var(--fb)",
  tiktok: "var(--tiktok)",
  zalo: "var(--zalo)",
  instagram: "var(--ig)",
  gemini: "#4285f4",
  chatgpt: "#10a37f",
  muse: "#7c3aed",
};
const DOT: Record<string, string> = { ok: "bg-success", bad: "bg-destructive", blocked: "bg-warning" };

function PlatformLogo({ platform, fallback }: { platform: string; fallback: string }) {
  const gradId = useId();
  const cls = "size-[54%] shrink-0";
  switch (platform) {
    case "facebook":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls} aria-hidden="true">
          <path d="M15.12 5.32H17V2.14A26.11 26.11 0 0 0 14.26 2c-2.72 0-4.58 1.66-4.58 4.7v2.62H6.61v3.56h3.07V22h3.68v-9.12h3.06l.46-3.56h-3.52V7.05c0-1.05.29-1.73 1.76-1.73Z" />
        </svg>
      );
    case "gemini":
      return (
        <svg viewBox="0 0 24 24" className="size-[60%] shrink-0" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#1ba1e3" />
              <stop offset="50%" stopColor="#9b72cb" />
              <stop offset="100%" stopColor="#d96570" />
            </linearGradient>
          </defs>
          <path
            d="M12 2C12.35 7.35 16.65 11.65 22 12C16.65 12.35 12.35 16.65 12 22C11.65 16.65 7.35 12.35 2 12C7.35 11.65 11.65 7.35 12 2Z"
            fill={`url(#${gradId})`}
          />
        </svg>
      );
    case "tiktok":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls} aria-hidden="true">
          <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1v-3.5a6.37 6.37 0 0 0-.79-.05A6.34 6.34 0 0 0 3.15 15a6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.34-6.34V8.8a8.28 8.28 0 0 0 4.76 1.5V6.84a4.82 4.82 0 0 1-1-.15Z" />
        </svg>
      );
    case "zalo":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls} aria-hidden="true">
          <path d="M12 2C6.48 2 2 6.03 2 11c0 2.75 1.38 5.21 3.55 6.86L4.5 22l4.41-1.93c.98.28 2.02.43 3.09.43 5.52 0 10-4.03 10-9S17.52 2 12 2Zm3.85 12.8H8.35a.65.65 0 0 1-.51-1.06l5.2-6.54H8.65a.65.65 0 0 1 0-1.3h6.95a.65.65 0 0 1 .51 1.05l-5.2 6.55h4.94a.65.65 0 1 1 0 1.3Z" />
        </svg>
      );
    case "instagram":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case "chatgpt":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls} aria-hidden="true">
          <path d="M22.28 9.82a5.98 5.98 0 0 0-.52-4.91 6.05 6.05 0 0 0-6.51-2.9A6.07 6.07 0 0 0 10.69 0a6.06 6.06 0 0 0-5.77 4.21 5.99 5.99 0 0 0-4 2.9 6.06 6.06 0 0 0 .75 7.1 5.98 5.98 0 0 0 .51 4.91 6.05 6.05 0 0 0 6.52 2.9A5.99 5.99 0 0 0 13.26 24a6.06 6.06 0 0 0 5.77-4.21 5.99 5.99 0 0 0 4-2.9 6.06 6.06 0 0 0-.75-7.07ZM13.26 22.43a4.48 4.48 0 0 1-2.88-1.04l.14-.08 4.78-2.76a.79.79 0 0 0 .39-.68v-6.74l2.02 1.17a.07.07 0 0 1 .04.05v5.58a4.5 4.5 0 0 1-4.49 4.5Zm-9.66-4.13a4.47 4.47 0 0 1-.54-3.01l.14.08 4.78 2.76a.77.77 0 0 0 .78 0l5.84-3.37v2.33a.08.08 0 0 1-.03.06l-4.84 2.79a4.5 4.5 0 0 1-6.13-1.64ZM2.34 7.9a4.49 4.49 0 0 1 2.37-1.97V11.6a.77.77 0 0 0 .39.68l5.81 3.35-2.02 1.17a.08.08 0 0 1-.07 0l-4.83-2.79A4.5 4.5 0 0 1 2.34 7.9Zm16.6 3.86-5.84-3.38 2.02-1.16a.08.08 0 0 1 .07 0l4.83 2.79a4.49 4.49 0 0 1-.68 8.1v-5.67a.79.79 0 0 0-.4-.68Zm2.01-3.02-.14-.09-4.77-2.78a.78.78 0 0 0-.79 0L9.41 9.23V6.9a.07.07 0 0 1 .03-.06l4.83-2.79a4.5 4.5 0 0 1 6.68 4.66ZM8.31 12.86l-2.02-1.16a.08.08 0 0 1-.04-.06V6.07a4.5 4.5 0 0 1 7.38-3.45l-.14.08L8.7 5.46a.79.79 0 0 0-.39.68v6.72Zm1.1-2.37 2.6-1.5 2.6 1.5v3l-2.6 1.5-2.6-1.5v-3Z" />
        </svg>
      );
    case "muse":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <path d="M4 18V6l4.5 6L13 6v12M17 10.5c1.5-2 3.5-2 3.5 0s-2 2-3.5 4c1.5 2 3.5 2 3.5 0" />
        </svg>
      );
    default:
      return <>{fallback}</>;
  }
}

/** Round avatar with a platform-coloured ring and a status dot. Falls back to the platform logo (or initial) when the picture fails to load. */
export function AccountAvatar({ account, className }: { account: Account; className?: string }) {
  const [broken, setBroken] = useState(false);
  const ring = RING[account.platform] ?? "var(--primary)";
  const fallback = (account.label || "?").trim().charAt(0).toUpperCase();
  return (
    <span
      className={cn("relative grid size-9 flex-none place-items-center rounded-full text-sm font-semibold", className)}
      style={{ color: ring, background: `color-mix(in srgb, ${ring} 12%, var(--card))`, boxShadow: `0 0 0 2px var(--card), 0 0 0 3.5px ${ring}` }}
    >
      <PlatformLogo platform={account.platform} fallback={fallback} />
      {account.picture && !broken && <img src={account.picture} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="absolute inset-0 size-full rounded-full object-cover" />}
      <span className={cn("absolute -bottom-px -right-px size-2.5 rounded-full border-2 border-card bg-muted-foreground", account.status && DOT[account.status])} />
    </span>
  );
}
