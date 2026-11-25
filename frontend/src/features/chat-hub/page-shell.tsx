import type { ReactNode } from "react";

// Shared frame of the settings pages: title + description + content.
export const PageShell = ({ title, description, children }: { title: ReactNode; description?: ReactNode; children: ReactNode }) => (
  <section className="max-w-[980px] px-[26px] pb-[60px] pt-[22px] max-md:p-4">
    <h1 className="mb-1 text-[21px] font-bold tracking-tight">{title}</h1>
    {description && <p className="text-[13px] text-muted-foreground">{description}</p>}
    {children}
  </section>
);
