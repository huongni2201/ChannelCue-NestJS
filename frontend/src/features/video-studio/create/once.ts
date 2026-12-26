// A paid AI request that is still running is not sent again: the second caller gets the same result.
const running = new Map<string, Promise<unknown>>();

export function once<T>(key: string, run: () => Promise<T>): Promise<T> {
  let current = running.get(key) as Promise<T> | undefined;
  if (!current) {
    current = run().finally(() => running.delete(key));
    running.set(key, current);
  }
  return current;
}

/** The user moved to another project while the AI was working, so the answer is dropped. */
export const STALE_PROJECT = "Dự án đã đổi trong lúc AI làm nên kết quả không được áp dụng.";
