/** Một việc chạy lâu đang chạy. `done`/`total`: bước đang ở; `stepAt`: lúc bắt đầu bước đó. */
export interface Activity {
  run: string;
  scope: string;
  ref: string;
  title: string;
  phase: string;
  done: number;
  total: number;
  startedAt: string;
  stepAt: string;
}
