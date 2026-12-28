/** Hàng đợi chạy từng việc một; việc người dùng đang chờ chen lên trước mọi việc nền. */
export function jobQueue() {
  const pending: { background: boolean; start: () => Promise<unknown> }[] = [];
  let working = false;
  function pump() {
    if (working) return;
    const item = pending.shift();
    if (!item) return;
    working = true;
    void item.start().finally(() => { working = false; pump(); });
  }
  return function queued<T>(job: () => Promise<T>, background = false): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const item = { background, start: () => Promise.resolve().then(job).then(resolve, reject) };
      const at = background ? -1 : pending.findIndex((p) => p.background);
      if (at < 0) pending.push(item);
      else pending.splice(at, 0, item);
      pump();
    });
  };
}
