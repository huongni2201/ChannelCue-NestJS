// Một cách ghi hồ sơ shop vào prompt cho mọi nơi: mỗi mục có nhãn, "không được nói" không bao giờ bị cắt.
const LABELS = [["name", "Doanh nghiệp"], ["industry", "Ngành"], ["products", "Sản phẩm/dịch vụ"], ["audience", "Khách hàng"],
  ["usp", "Điểm khác biệt"], ["tone", "Giọng văn"], ["avoid", "Không được nói hoặc hứa"]] as const;
const MAX_SHORT_FIELD = 400;

/** Dùng chung cho mọi prompt viết nội dung. */
export const NO_INVENT_RULE = "Không bịa giá, ưu đãi, số liệu, cam kết hay đánh giá của khách không có trong thông tin được đưa.";

const cut = (text: string, max: number) => text.length <= max ? text : max > 1 ? text.slice(0, max - 1) + "…" : "";

/** `max` chỉ ép phần mô tả; riêng điều cấm luôn đủ. */
export function formatBusinessProfile(profile: unknown, max = 2000): string {
  if (!profile || typeof profile !== "object") return "";
  const raw = profile as Record<string, unknown>;
  const fields = LABELS.map(([key, label]) => {
    const value = typeof raw[key] === "string" ? raw[key].trim() : "";
    return { key, label, value: key === "avoid" || key === "products" ? value : cut(value, MAX_SHORT_FIELD) };
  }).filter((f) => f.value);
  const line = (f: { label: string; value: string }) => `${f.label}: ${f.value}`;
  // Ô sản phẩm là ô dài: nhận phần còn lại sau khi mọi ô khác đã có chỗ.
  const used = fields.filter((f) => f.key !== "products").reduce((n, f) => n + line(f).length + 1, 0);
  return fields.map((f) => f.key === "products" ? { ...f, value: cut(f.value, max - used - f.label.length - 2) } : f)
    .filter((f) => f.value).map(line).join("\n");
}
