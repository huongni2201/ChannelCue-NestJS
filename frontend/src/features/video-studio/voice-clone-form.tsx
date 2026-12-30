import { useState, type FormEvent } from "react";
import { uploadVoice } from "./api";
import { Alert, Button } from "./components/ui";

/** Thêm một giọng từ tệp ghi âm. Lỗi thì giữ nguyên những gì đã nhập. */
export function VoiceCloneForm({ onDone }: { onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [voice, setVoice] = useState({ name: "", gender: "Nữ", region: "Bắc" });
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      await uploadVoice(file, { ...voice, rights: rights ? "1" : "" });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không clone được giọng");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="formStack voiceClone">
      <p className="ccMuted">Chọn bản ghi âm một người nói, rõ tiếng, không nhạc nền. App dùng 8 giây đầu có tiếng, cần ít nhất 3 giây. Mọi việc chạy trên máy này.</p>
      <label className="ccField">
        Tệp ghi âm
        <input type="file" accept="audio/*,video/mp4" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <div className="voiceFilters">
        <label className="ccField">
          Tên giọng
          <input value={voice.name} maxLength={40} required onChange={(e) => setVoice({ ...voice, name: e.target.value })} />
        </label>
        <label className="ccField">
          Giới tính của giọng
          <select value={voice.gender} onChange={(e) => setVoice({ ...voice, gender: e.target.value })}><option>Nữ</option><option>Nam</option></select>
        </label>
        <label className="ccField">
          Miền của giọng
          <select value={voice.region} onChange={(e) => setVoice({ ...voice, region: e.target.value })}><option>Bắc</option><option>Trung</option><option>Nam</option></select>
        </label>
      </div>
      <label className="remixRights">
        <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />
        <span>Đây là giọng của tôi, hoặc người có giọng này đã đồng ý</span>
      </label>
      {error && <Alert variant="error">{error}</Alert>}
      <div className="ccActions">
        <Button type="submit" size="sm" disabled={busy || !rights || !file || !voice.name.trim()}>{busy ? "Đang clone…" : "Clone giọng này"}</Button>
      </div>
    </form>
  );
}
