import { useEffect, useState } from "react";
import { call, type Job } from "./api";

export interface Watched { id: string; prefixLog: string[] }

/** Polls one build job every 2.5 s (never two requests at once) until it finishes. */
export function useJob(watched: Watched | null, onFinish: (job: Job) => void) {
  const [log, setLog] = useState("");
  useEffect(() => {
    if (!watched) return;
    let stopped = false, busy = false;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        const job = await call<Job>(`jobs/${watched.id}`);
        if (stopped) return;
        setLog([...watched.prefixLog, ...job.nhatKy].join("\n"));
        if (job.trangThai === "xong" || job.trangThai === "loi" || job.trangThai === "da-dung") { clearInterval(timer); onFinish(job); }
      } catch { /* the bridge is restarting: try again next tick */ } finally { busy = false; }
    };
    const timer = setInterval(tick, 2500);
    void tick();
    return () => { stopped = true; clearInterval(timer); };
    // onFinish is intentionally not a dependency: the job, not the callback identity, decides when to restart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watched]);
  return log;
}
