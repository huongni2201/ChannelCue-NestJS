import type { ReactNode } from "react";
import { useApp } from "@/app-context";
import { Badge } from "@/components/ui/badge";
import { isTemporaryTunnel } from "@/lib/format";

export const cardClass = "p-[18px] hover:border-primary/40 hover:shadow-md";

export function ChannelHeader({ color, logo, name, labels, beta, statusBadge }: { color: string; logo: string; name: string; labels: string[]; beta?: boolean; statusBadge?: ReactNode }) {
  return (
    <div className="mb-2.5 flex items-center gap-3">
      <div className="grid size-[42px] shrink-0 place-items-center rounded-[11px] text-[15px] font-extrabold text-white" style={{ background: color }} aria-hidden>{logo}</div>
      <div>
        <h2 className="text-base font-semibold">{name}</h2>
        <div className="mt-[3px] flex flex-wrap gap-[5px]">
          {labels.map((label) => <span key={label} className="rounded-full border bg-background px-[7px] text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{label}</span>)}
          {beta && <Badge variant="beta" className="px-[7px] py-px text-[10px] font-bold uppercase tracking-wide">Beta</Badge>}
        </div>
      </div>
      <div className="ml-auto">{statusBadge}</div>
    </div>
  );
}

export const Muted = ({ children, className }: { children: ReactNode; className?: string }) =>
  <p className={"text-[13px] text-muted-foreground " + (className ?? "")}>{children}</p>;

/** Public base URL that webhooks are registered against, and whether it is the throw-away tunnel. */
export function useWebhookBase() {
  const { status } = useApp();
  const { origin: base, error } = status.webhook;
  const baseUrl = base || (error ? "(" + error + ")" : "(đang mở đường HTTPS — đợi vài giây)");
  return { baseUrl, isTemporary: isTemporaryTunnel(baseUrl) };
}
