import { Checkbox, Field, Select } from "@/shared/ui/input";
import { CHANNEL_LABELS, CONTENT_KEYS, CONTENT_TYPES, readContent, type PostContent } from "@shared/post-content";

/** Chọn loại bài và kênh đăng. Loại chỉ có một kênh thì không hiện ô kênh. */
export function ContentPicker({ value, onChange, disabled }: { value: PostContent; onChange: (next: PostContent) => void; disabled?: boolean }) {
  const { channels } = CONTENT_TYPES[value.contentType];
  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
      <Field label="Loại bài">
        <Select className="w-auto" disabled={disabled} value={value.contentType} onChange={(e) => onChange(readContent(e.target.value))}>
          {CONTENT_KEYS.map((key) => <option key={key} value={key}>{CONTENT_TYPES[key].label}</option>)}
        </Select>
      </Field>
      {channels.length > 1 && (
        <div role="group" aria-label="Kênh đăng" className="flex min-h-9 flex-wrap items-center gap-3">
          {channels.map((channel) => {
            const on = value.channels.includes(channel);
            return (
              <Checkbox key={channel} checked={on} disabled={disabled || (on && value.channels.length === 1)}
                onChange={() => onChange({ ...value, channels: channels.filter((c) => (c === channel ? !on : value.channels.includes(c))) })}>
                {CHANNEL_LABELS[channel]}
              </Checkbox>
            );
          })}
        </div>
      )}
    </div>
  );
}
