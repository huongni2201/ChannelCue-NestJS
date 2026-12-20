import { useCallback } from "react";
import { useRemote } from "@/shared/lib/use-remote";
import { Chip } from "@/shared/ui/choice";
import { toLocalInput } from "../post-model";
import { postsApi } from "./api";
import { DEFAULT_BEST_HOURS, nextBestSlot } from "./post-request";

export function BestTime({ account, setAt }: { account: string; setAt: (value: string) => void }) {
  const load = useCallback((signal: AbortSignal) => postsApi.bestTime(account, signal), [account]);
  const { data, error, reload } = useRemote(load);
  const best = data ?? { hours: DEFAULT_BEST_HOURS, source: "default" };
  return (
    <>
      <Chip
        title="Đặt vào giờ vàng gần nhất"
        onClick={() => setAt(toLocalInput(nextBestSlot(best.hours, new Date())))}
      >
        Giờ vàng: {best.hours.map((h) => `${h}h`).join(" · ")}
        {best.source === "default" ? " (chưa có số liệu)" : ""}
      </Chip>
      {error && <button className="text-xs underline" onClick={() => void reload()}>Tải lại giờ vàng</button>}
    </>
  );
}
