import { Badge } from "@/components/ui/badge";
import { isChannelRunning } from "./channels";

// Channel status text from the server: running → green, mentions "lỗi" → red, anything else → grey.
export const ChannelStatusBadge = ({ status }: { status?: string }) =>
  <Badge variant={isChannelRunning(status) ? "ok" : /lỗi/.test(status ?? "") ? "error" : "default"}>{status}</Badge>;
