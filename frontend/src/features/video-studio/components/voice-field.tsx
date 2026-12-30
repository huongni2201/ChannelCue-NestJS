import { useId } from "react";
import type { Capabilities } from "../api";
import { Icon } from "./icons";
import { Button } from "./ui";
import { useVoicePreview } from "./use-voice-preview";

/** Ô chọn giọng VieNeu cho một video, kèm nghe thử. `value` rỗng: giọng mặc định của máy. Máy chưa có VieNeu thì không hiện. */
export function VoiceField({ capabilities, value, onChange }: { capabilities?: Capabilities; value: string; onChange: (voice: string) => void }) {
  const id = useId();
  const preview = useVoicePreview();
  const voices = capabilities?.voices ?? [];
  if (!voices.length) return null;
  const voice = value || capabilities?.defaultVoice || "";
  return (
    <div className="ccField">
      <label htmlFor={id}>Giọng đọc</label>
      <div className="voicePick">
        <select id={id} value={value} onChange={(e) => { preview.stop(); onChange(e.target.value); }}>
          <option value="">Mặc định ({capabilities?.defaultVoice})</option>
          {voices.map((v) => <option key={v.name} value={v.name}>{[v.name, v.description].filter(Boolean).join(" · ")}</option>)}
          {/* Bản nháp cũ chọn giọng đã bị xoá: nói ra thay vì lặng lẽ đổi giọng. */}
          {value && !voices.some((v) => v.name === value) && <option value={value}>{value} (không còn trên máy)</option>}
        </select>
        <Button type="button" variant="outline" onClick={() => (preview.active ? preview.stop() : void preview.play(voice))}>
          <Icon name={preview.active ? "square" : "play"} size={13} />
          {preview.loading ? "Đang đọc…" : preview.active ? "Dừng" : "Nghe thử"}
        </Button>
      </div>
      {preview.error && <p role="alert" className="textError">{preview.error}</p>}
    </div>
  );
}
