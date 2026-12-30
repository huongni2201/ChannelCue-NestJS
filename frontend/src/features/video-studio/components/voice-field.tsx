import type { Capabilities } from "../api";

/** Ô chọn giọng VieNeu cho một video. `value` rỗng: giọng mặc định của máy. Máy chưa có VieNeu thì không hiện. */
export function VoiceField({ capabilities, value, onChange }: { capabilities?: Capabilities; value: string; onChange: (voice: string) => void }) {
  const voices = capabilities?.voices ?? [];
  if (!voices.length) return null;
  return (
    <label className="ccField">
      Giọng đọc
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Mặc định ({capabilities?.defaultVoice})</option>
        {voices.map((v) => <option key={v.name} value={v.name}>{[v.name, v.description].filter(Boolean).join(" · ")}</option>)}
        {/* Bản nháp cũ chọn giọng đã bị xoá: nói ra thay vì lặng lẽ đổi giọng. */}
        {value && !voices.some((v) => v.name === value) && <option value={value}>{value} (không còn trên máy)</option>}
      </select>
    </label>
  );
}
