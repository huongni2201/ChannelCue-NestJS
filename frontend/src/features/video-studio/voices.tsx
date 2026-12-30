import { useCallback, useState } from "react";
import { useRemote } from "@/shared/lib/use-remote";
import { call, read, remove, type LibraryVoice, type VoiceLibrary } from "./api";
import { Icon } from "./components/icons";
import { Alert, Badge, Button, Card, SectionHeader } from "./components/ui";
import { SAMPLE_TEXT, useVoicePreview } from "./components/use-voice-preview";
import { VoiceCloneForm } from "./voice-clone-form";

// Mô tả của VieNeu luôn theo khuôn "Nữ · Bắc · Phong cách tự nhiên".
const FILTERS = ["Giới tính", "Vùng miền", "Phong cách"];
const traits = (voice: LibraryVoice) => voice.description.split(" · ");
const message = (e: unknown) => (e instanceof Error ? e.message : "Có lỗi xảy ra");

/** Tab Giọng đọc: nghe, lọc, clone, xoá và đặt giọng mặc định. `onChanged` để các ô chọn giọng tải lại danh sách. */
export function Voices({ onChanged }: { onChanged: () => void }) {
  const load = useCallback((signal: AbortSignal) => read<VoiceLibrary>("voices", signal), []);
  const { data, error, reload } = useRemote(load);
  const preview = useVoicePreview();
  const [sample, setSample] = useState(SAMPLE_TEXT);
  const [filter, setFilter] = useState(["", "", ""]);
  const [cloning, setCloning] = useState(false);
  const [busy, setBusy] = useState("");
  const [failure, setFailure] = useState("");

  const refresh = async () => { await reload(); onChanged(); };
  const change = async (name: string, action: () => Promise<unknown>) => {
    setFailure("");
    setBusy(name);
    try { await action(); } catch (e) { setFailure(message(e)); }
    await refresh();
    setBusy("");
  };
  const discard = (name: string) => {
    if (!confirm(`Xoá giọng ${name}? Bản ghi âm của giọng cũng bị xoá, không lấy lại được.`)) return;
    preview.stop();
    void change(name, () => remove(`voices/${encodeURIComponent(name)}`));
  };

  if (!data) return <Card>{error ? <Alert variant="error">{error}</Alert> : <div className="emptyState">Đang tải…</div>}</Card>;
  if (!data.installed) return <Card><Alert variant="warning">Máy chưa cài giọng đọc VieNeu. Cài xong thì đặt đường dẫn Python vào VIENEU_PYTHON trong tệp .env.</Alert></Card>;

  const shown = data.voices.filter((v) => filter.every((want, i) => !want || traits(v)[i] === want));
  const options = (i: number) => [...new Set(data.voices.map((v) => traits(v)[i]).filter(Boolean))];

  return (
    <Card>
      <SectionHeader
        title={`Giọng đọc (${data.voices.length})`}
        description="Dùng khi ghép và dựng video ở Bước 5, và khi tải video về dựng lại."
        actions={<Button variant="outline" aria-expanded={cloning} onClick={() => setCloning(!cloning)}><Icon name="plus" size={14} />Clone giọng</Button>}
      />
      {cloning && <VoiceCloneForm onDone={() => { setCloning(false); void refresh(); }} />}
      <label className="ccField">
        Câu nghe thử
        <input value={sample} maxLength={200} onChange={(e) => setSample(e.target.value)} />
      </label>
      <div className="voiceFilters">
        {FILTERS.map((label, i) => (
          <label key={label} className="ccField">
            {label}
            <select value={filter[i]} onChange={(e) => setFilter(filter.map((old, j) => (j === i ? e.target.value : old)))}>
              <option value="">Tất cả</option>
              {options(i).map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </label>
        ))}
      </div>
      {(failure || preview.error || error) && <Alert variant="error">{failure || preview.error || error}</Alert>}
      {data.lost.length > 0 && (
        <Alert variant="warning">
          VieNeu đã được cài lại nên thiếu giọng clone. App còn giữ bản ghi âm để khôi phục.
          <ul className="voiceLost">
            {data.lost.map(({ name }) => (
              <li key={name}>
                <b>{name}</b>
                <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void change(name, () => call("voices/restore", { name }))}>{busy === name ? "Đang làm…" : "Khôi phục"}</Button>
                <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => discard(name)}>Xoá</Button>
              </li>
            ))}
          </ul>
        </Alert>
      )}
      {shown.length === 0 ? <div className="emptyState">Không có giọng nào khớp bộ lọc.</div> : (
        <ul className="queueList">
          {shown.map((voice) => {
            const active = preview.active === voice.name;
            return (
              <li key={voice.name} className="queueItem voiceItem">
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`${active ? "Dừng" : "Nghe thử"} ${voice.name}`}
                  disabled={!active && !sample.trim()}
                  onClick={() => (active ? preview.stop() : void preview.play(voice.name, sample))}
                >
                  <Icon name={active ? "square" : "play"} size={13} />
                  {active && preview.loading ? "Đang đọc…" : active ? "Dừng" : "Nghe"}
                </Button>
                <div className="min-w-0 flex-1">
                  <div className="queueTitle">{voice.name}</div>
                  <div className="queueMeta">{voice.description}</div>
                </div>
                {voice.name === data.defaultVoice
                  ? <Badge variant="default">Mặc định</Badge>
                  : <Button variant="ghost" size="sm" disabled={!!busy} aria-label={`Đặt ${voice.name} làm mặc định`} onClick={() => void change(voice.name, () => call("voices/default", { name: voice.name }))}>Đặt mặc định</Button>}
                {voice.clone && (
                  <Button variant="ghost" size="sm" disabled={!!busy} aria-label={`Xoá giọng ${voice.name}`} onClick={() => discard(voice.name)}><Icon name="trash" size={13} />Xoá</Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
