import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";

/** Tải lỗi: nói lỗi gì và cho thử lại, không để trang trắng. */
export const LoadFailed = ({ error, retry }: { error: string; retry: () => unknown }) => (
  <Card role="alert" className="flex flex-wrap items-center justify-between gap-2 text-destructive">
    <span>{error}</span>
    <Button size="sm" onClick={() => void retry()}>Thử lại</Button>
  </Card>
);
