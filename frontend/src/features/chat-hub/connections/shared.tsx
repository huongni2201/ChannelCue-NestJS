import type { ReactNode } from "react";
import { useApp } from "../context";
import { Badge } from "@/shared/ui/badge";
import { isTemporaryTunnel } from "../format";

export const cardClass = "p-4";

export function ChannelHeader({ color, logo, name, labels, beta, statusBadge }: { color: string; logo: ReactNode; name: string; labels: string[]; beta?: boolean; statusBadge?: ReactNode }) {
  return (
    <div className="mb-2.5 flex items-center gap-3">
      <div className="grid size-10 shrink-0 place-items-center rounded-lg text-[15px] font-semibold text-white" style={{ background: color }} aria-hidden>{logo}</div>
      <div>
        <h2 className="text-base font-semibold">{name}</h2>
        <div className="mt-[3px] flex flex-wrap gap-x-2 gap-y-1">
          {labels.map((label) => <span key={label} className="text-xs text-muted-foreground">{label}</span>)}
          {beta && <Badge variant="beta" className="py-0">Beta</Badge>}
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
