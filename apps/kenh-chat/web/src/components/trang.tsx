import type { ReactNode } from "react";

// Khung chung của các trang cấu hình: tiêu đề + mô tả + nội dung.
export const Trang = ({ tieuDe, mota, children }: { tieuDe: ReactNode; mota?: ReactNode; children: ReactNode }) => (
  <section className="max-w-[980px] px-[26px] pb-[60px] pt-[22px] max-md:p-4">
    <h1 className="mb-1 text-[21px] font-bold tracking-tight">{tieuDe}</h1>
    {mota && <p className="text-[13px] text-muted-foreground">{mota}</p>}
    {children}
  </section>
);
