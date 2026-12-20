export interface PollOptions<T> {
  read: (signal: AbortSignal) => Promise<T>;
  done: (value: T) => boolean;
  intervalMs: number;
  timeoutMs: number;
  signal?: AbortSignal;
  retry?: (error: unknown) => boolean;
}

/** A single read at a time, ending on success, deadline or caller cancellation. */
export async function pollUntil<T>({ read, done, intervalMs, timeoutMs, signal, retry = () => true }: PollOptions<T>): Promise<T | undefined> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  while (!combined.aborted) {
    try {
      const result = await read(combined);
      if (combined.aborted) break;
      if (done(result)) return result;
    } catch (error) {
      if (combined.aborted) break;
      if (!retry(error)) throw error;
    }
    await new Promise<void>(resolve => {
      if (combined.aborted) return resolve();
      const stop = () => {
        clearTimeout(timer);
        combined.removeEventListener("abort", stop);
        resolve();
      };
      const timer = setTimeout(stop, intervalMs);
      combined.addEventListener("abort", stop, { once: true });
    });
  }
  signal?.throwIfAborted();
  return undefined;
}
