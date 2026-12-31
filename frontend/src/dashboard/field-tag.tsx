// Nhãn và bộ lọc lĩnh vực cho màn gom bài của mọi lĩnh vực. Chỉ có một lĩnh vực thì không hiện gì.
import { DEFAULT_FIELD_ID } from "@shared/fields";
import { Badge } from "@/shared/ui/badge";
import { Select } from "@/shared/ui/input";
import { cn } from "@/shared/lib/utils";
import { useFields } from "./field-context";

/** `short`: chữ viết tắt cho chỗ hẹp, máy đọc màn hình vẫn đọc đủ tên. */
export function FieldTag({ fieldId = DEFAULT_FIELD_ID, short, className }: { fieldId?: string; short?: boolean; className?: string }) {
  const { fields } = useFields();
  const name = fields.length > 1 && fields.find((field) => field.id === fieldId)?.name;
  if (!name) return null;
  const initials = name.split(/\s+/).map((word) => [...word][0]).join("").slice(0, 3).toUpperCase();
  return <Badge className={cn("relative", className)} title={name}>{short ? <><span aria-hidden="true">{initials}</span><span className="sr-only">{name}</span></> : name}</Badge>;
}

/** Bộ lọc là của riêng màn đang mở, không theo nút chọn ở đầu trang. */
export function FieldFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { fields } = useFields();
  if (fields.length < 2) return null;
  return (
    <Select aria-label="Lọc theo lĩnh vực" className="w-auto max-w-full" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="all">Tất cả lĩnh vực</option>
      {fields.map((field) => <option key={field.id} value={field.id}>{field.name}</option>)}
    </Select>
  );
}

export const matchesField = (filter: string, record: { fieldId?: string }): boolean =>
  filter === "all" || (record.fieldId || DEFAULT_FIELD_ID) === filter;
