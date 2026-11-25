import { useRef, useState, type PointerEvent } from "react";
import { rel, type Frame } from "./api";

const MAX_FRAMES = 8;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const round = (v: number) => Math.round(v * 1000) / 1000;

/** Video preview with a drag-to-draw overlay. Frames are stored as 0..1 fractions of the picture, as the bridge expects. */
export function FrameDrawer({ file, isOutput, frames, onChange }: { file: string; isOutput?: boolean; frames: Frame[]; onChange: (frames: Frame[]) => void }) {
  const layer = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const point = (e: PointerEvent) => {
    const box = layer.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - box.left) / box.width), y: clamp((e.clientY - box.top) / box.height) };
  };
  const down = (e: PointerEvent) => { setStart(point(e)); layer.current!.setPointerCapture(e.pointerId); };
  const up = (e: PointerEvent) => {
    if (!start) return;
    const end = point(e);
    const frame = { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y) };
    setStart(null);
    if (frame.w > 0.02 && frame.h > 0.01 && frames.length < MAX_FRAMES) {
      onChange([...frames, { x: round(frame.x), y: round(frame.y), w: round(frame.w), h: round(frame.h) }]);
    }
  };
  const src = rel(`${isOutput ? "files" : "preview"}/${file.replace(/^\//, "")}`);
  return (
    <div className="frameDrawerWrap">
      <video src={src} controls playsInline muted />
      <div className="frameOverlay" ref={layer} onPointerDown={down} onPointerUp={up}>
        {frames.map((f, i) => (
          <div
            key={i}
            className="frameBox"
            style={{ left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%` }}
          />
        ))}
      </div>
    </div>
  );
}
