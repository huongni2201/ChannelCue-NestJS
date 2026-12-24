import type { BusinessProfile } from "../modules/chat-hub/domain/business-profile.mjs";

// Hồ sơ công ty mẫu cho chế độ demo; chạy thật phải tự khai `businessProfile` trong cấu hình.
export const DEMO_PROFILE: BusinessProfile = {
  name: "Tiệm bánh Mây",
  industry: "bánh ngọt",
  searchKeywords: ["bánh kem sinh nhật hà nội", "bánh kem ít ngọt", "tiệm bánh mới mở hà nội"],
  competitors: ["thuhuongbakery98", "coco.homebaked"],
};
