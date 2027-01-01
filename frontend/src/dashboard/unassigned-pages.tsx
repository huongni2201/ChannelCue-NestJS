// Dòng nhắc ở chỗ chọn Page: Page chưa gán lĩnh vực bị ẩn, phải gán ở Hồ sơ mới chọn được.
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { navigateTo } from "./navigation";

export function UnassignedPages({ count }: { count: number }) {
  if (!count) return null;
  return (
    <Alert className="my-0 flex flex-wrap items-center justify-between gap-2">
      <span>Còn {count} Page chưa gán lĩnh vực.</span>
      <Button size="sm" onClick={() => navigateTo("business-profile")}>Gán ở Hồ sơ</Button>
    </Alert>
  );
}
