import { useState, type ReactNode, useRef } from "react";
import { Icon } from "@/shared/ui/icons";
import { Chip } from "@/shared/ui/choice";
import { Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { cn } from "@/shared/lib/utils";
import { mediaSrc, type Media } from "../post-model";
import { readDataUrl } from "@/shared/lib/read-data-url";

const MAX_IMAGE_MB = 4, MAX_VIDEO_MB = 30;

/** Form column + preview column used by every platform. */
export const Body = ({ form, preview }: { form: ReactNode; preview: ReactNode }) => (
  <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]"><div className="grid min-w-0 content-start gap-4">{form}</div><aside className="min-w-0">{preview}</aside></div>
);

/** Labelled form block. */
export const Block = ({ label, aside, children }: { label: ReactNode; aside?: ReactNode; children: ReactNode }) => (
  <section>
    <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[13px]"><span className="font-semibold">{label}</span>{aside && <span className="text-xs text-muted-foreground">{aside}</span>}</div>
    {children}
  </section>
);

/** Single-choice chips (post type, privacy…). */
export function Chips<T extends string>({ label, options, value, onChange }: { label: string; options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([v, text]) => <Chip key={v} active={v === value} onClick={() => onChange(v)}>{text}</Chip>)}
    </div>
  );
}

/** Text area with a character counter. */
export function ContentBox({ value, onChange, placeholder, max, rows }: { value: string; onChange: (v: string) => void; placeholder: string; max?: number; rows?: number }) {
  const over = max != null && value.length > max;
  return (
    <div className="rounded-xl border">
      <Textarea aria-label={placeholder} className="min-h-28 border-0" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
      <div className={cn("border-t px-3 py-1.5 text-right text-xs text-muted-foreground", over && "text-destructive")}>{value.length}{max ? ` / ${max}` : ""} ký tự</div>
    </div>
  );
}

/** Drop zone + thumbnails. `multiple` false keeps only the latest file. */
export function MediaField({ media, setMedia, accept, hint, multiple = true }: { media: Media[]; setMedia: (m: Media[]) => void; accept: string; hint: string; multiple?: boolean }) {
  const [over, setOver] = useState(false);
  const latest = useRef(media);
  latest.current = media; // hai lượt thêm tệp chồng nhau không đè nhau
  const add = async (files: FileList | File[] | null) => {
    const added: Media[] = [];
    for (const file of Array.from(files ?? [])) {
      const max = file.type.startsWith("video") ? MAX_VIDEO_MB : MAX_IMAGE_MB;
      if (file.size > max * 1024 * 1024) { toast(`${file.name} lớn hơn ${max}MB`); continue; }
      try { added.push({ name: file.name, type: file.type, dataUrl: await readDataUrl(file) }); } catch (e) { toast(`${file.name}: ${(e as Error).message}`); }
    }
    setMedia(multiple ? [...latest.current, ...added] : added.length ? added.slice(-1) : latest.current);
  };
  return (
    <div className="grid gap-2">
      <label
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void add(e.dataTransfer.files); }}
        className={cn("grid cursor-pointer place-items-center gap-0.5 rounded-lg border border-dashed px-3 py-4 text-center text-[13px] text-muted-foreground transition-colors hover:bg-muted has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary", over && "border-primary bg-primary-soft")}>
        <span className="text-xl leading-none" aria-hidden="true">＋</span><span>{hint}</span>
        <input type="file" className="sr-only" multiple={multiple} accept={accept} onChange={(e) => { void add(e.target.files); e.target.value = ""; }} />
      </label>
      {media.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {media.map((m, i) => (
            <div key={i} className="relative size-20 overflow-hidden rounded-lg border">
              {m.type.startsWith("video") ? <video src={mediaSrc(m)} muted className="size-full object-cover" /> : <img src={mediaSrc(m)} alt={m.name} className="size-full object-cover" />}
              <button type="button" aria-label={`Bỏ ${m.name}`} className="absolute right-0.5 top-0.5 grid size-6 place-items-center rounded-full bg-black/60 text-xs text-white" onClick={() => setMedia(media.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
