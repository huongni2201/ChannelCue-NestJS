import { AsyncResource } from 'node:async_hooks';

/** Hàng đợi chạy tối đa `limit` việc một lúc (hàm thì đọc lại mỗi lần, để đổi cài đặt có tác dụng ngay); việc người dùng đang chờ chen lên trước mọi việc nền. */
export function jobQueue(limit: () => number = () => 1) {
  const pending: { background: boolean; start: () => Promise<unknown> }[] = [];
  let working = 0;
  function pump() {
    while (working < limit() && pending.length) {
      working++;
      void pending.shift()!.start().finally(() => { working--; pump(); });
    }
  }
  return function queued<T>(job: () => Promise<T>, background = false): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      // Việc phải chờ được việc trước khởi động: giữ ngữ cảnh (lĩnh vực) của người xếp, không lấy của việc trước.
      const run = AsyncResource.bind(job);
      const item = { background, start: () => Promise.resolve().then(run).then(resolve, reject) };
      const at = background ? -1 : pending.findIndex((p) => p.background);
      if (at < 0) pending.push(item);
      else pending.splice(at, 0, item);
      pump();
    });
  };
}
