import type { ReactNode } from "react";

// Shared frame of the settings pages: title + description + content (synced with Dashboard PageHost).
export const PageShell = ({ title, description, children }: { title: ReactNode; description?: ReactNode; children: ReactNode }) => (
  <section className="max-w-[1000px] px-5 pb-14 pt-5 md:px-7">
    <h1 className="mb-1 text-[19px] font-bold tracking-tight text-foreground">{title}</h1>
    {description && <p className="text-[13px] text-muted-foreground">{description}</p>}
    {children}
  </section>
);
