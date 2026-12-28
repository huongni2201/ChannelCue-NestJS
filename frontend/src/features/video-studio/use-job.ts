import { useCallback, useEffect, useRef, useState } from "react";
import { useRemote } from "@/shared/lib/use-remote";
import { read, type Job } from "./api";
import { readRenderJob } from "./job-lost";

export interface Watched { id: string; prefixLog: string[]; projectId?: string }

const isTerminal = (job?: Job | null) => job && ["completed", "error", "stopped"].includes(job.status);

/** Watch one render, keeping its last log after completion. */
export function useJob(watched: Watched | null, onFinish: (job: Job) => void) {
  const [log, setLog] = useState("");
  const finished = useRef<Watched | null>(null);
  const finish = useRef(onFinish);
  finish.current = onFinish;
  const load = useCallback((signal: AbortSignal) => watched
    ? readRenderJob(read<Job>("jobs/" + encodeURIComponent(watched.id), signal))
    : Promise.resolve(null), [watched]);
  const { data: job } = useRemote(load, job => watched && !isTerminal(job) ? 2500 : undefined);
  useEffect(() => {
    if (!watched || !job) return;
    setLog([...watched.prefixLog, ...job.logs].join("\n"));
    if (isTerminal(job) && finished.current !== watched) {
      finished.current = watched;
      finish.current(job);
    }
  }, [watched, job]);
  return log;
}
