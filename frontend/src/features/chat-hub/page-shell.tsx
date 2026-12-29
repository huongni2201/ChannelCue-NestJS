import type { ReactNode } from "react";

// Shared frame of the settings pages: description + content; tiêu đề và lề do Topbar/PageHost lo.
export const PageShell = ({ description, children, wide }: { wide?: boolean; description?: ReactNode; children: ReactNode }) => (
  <section className={wide ? undefined : "max-w-[1000px]"}>
    {description && <p className="mb-3 max-w-[90ch] text-muted-foreground">{description}</p>}
    {children}
  </section>
);
