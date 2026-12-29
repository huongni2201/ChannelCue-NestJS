import { z } from 'zod';
import type { ProductInfo } from './product-url.mjs';
import { scriptSchema } from './service.mjs';
import { wordLimit } from './create-helpers.mjs';

export const ANGLES = {
  review: 'Review thật',
  compare: 'So sánh',
  pain: 'Giải quyết nỗi đau',
  deal: 'Săn deal',
} as const;

export type Angle = keyof typeof ANGLES;

export const ALL_ANGLES = Object.keys(ANGLES) as Angle[];

const angleKeySchema = z.enum(['review', 'compare', 'pain', 'deal']);

export const anglesSchema: z.ZodType<{ scripts: { angle: Angle; hook: string; body: string; cta: string }[] }, unknown> = z.object({
  scripts: z.array(z.object({ angle: angleKeySchema }).and(scriptSchema)).min(1, 'scripts cần ít nhất 1 kịch bản'),
});

export function angleSystemPrompt(): string {
  return (
    'Bạn là biên kịch video bán hàng affiliate cho doanh nghiệp Việt Nam. '
    + 'Chỉ dùng đúng thông tin sản phẩm được cung cấp và ảnh mẫu đi kèm. '
    + 'Không bịa đánh giá, con số hay tính năng không có trong dữ liệu. '
    + 'Trả về DUY NHẤT JSON dạng {"scripts":[{"angle":"review|compare|pain|deal","hook":"1 câu mở thu hút","body":"nội dung chính ngắn gọn đúng nhịp thời lượng, mỗi ý xuống dòng","cta":"1 câu kêu gọi hành động rõ ràng"}]}. '
    + 'Viết tự nhiên để đọc thành tiếng, không chèn ký hiệu markdown hay emoji dư thừa.'
  );
}

export function angleUserPrompt(product: ProductInfo, angles: Angle[], durationSec: number, shop = ''): string {
  const list = angles.length ? angles : ALL_ANGLES;
  const priceLine = product.price != null
    ? `Giá: ${product.price.toLocaleString('vi-VN')} ${product.currency || 'VND'}`
    : '';
  const ratingLine = product.rating != null
    ? `Đánh giá: ${product.rating}${product.reviewCount != null ? ` (${product.reviewCount.toLocaleString('vi-VN')} lượt đánh giá)` : ''}`
    : '';
  return [
    `Sản phẩm: ${String(product.title || '').trim()}`,
    priceLine,
    ratingLine,
    product.description ? `Mô tả sản phẩm:\n${String(product.description).slice(0, 2000)}` : '',
    shop,
    `Thời lượng mục tiêu mỗi kịch bản: ${durationSec} giây. ${wordLimit(durationSec)}`,
    `Hãy viết đúng ${list.length} kịch bản theo các góc sau:`,
    ...list.map((a) => `- ${a}: ${ANGLES[a]}`),
    'Không bịa đánh giá, con số hay tính năng không có trong dữ liệu.',
  ].filter(Boolean).join('\n');
}
