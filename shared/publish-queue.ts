/** Một nơi đang chờ được đăng (tab Hàng đợi). `at` rỗng = chờ tới lượt ngay. */
export interface QueueItem {
  postId: string;
  content: string;
  account: string;
  target: string;
  state: "queued" | "scheduled" | "limited";
  at: string;
}
