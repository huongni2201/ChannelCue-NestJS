import type { ReactNode } from "react";
import type { CustomerTag } from "./types";
import { cn } from "@/shared/lib/utils";

export const TagChip = ({ tag, className, children }: { tag: CustomerTag; className?: string; children?: ReactNode }) => (
  <span className={cn("mr-[3px] inline-block rounded-full px-[7px] text-[11px] font-semibold leading-[17px] text-white", className)} style={{ background: tag.color }}>
    {children ?? tag.name}
  </span>
);

/** Chips for the tags whose ids are listed; unknown ids (deleted tags) are skipped. */
export const TagChips = ({ ids, tags, className }: { ids: string[]; tags: CustomerTag[]; className?: string }) => (
  <>{ids.map((id) => tags.find((tag) => tag.id === id)).filter((tag): tag is CustomerTag => !!tag)
    .map((tag) => <TagChip key={tag.id} tag={tag} className={className} />)}</>
);
