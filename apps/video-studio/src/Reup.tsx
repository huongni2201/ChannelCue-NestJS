import { AbsoluteFill, Audio, Img, Loop, OffthreadVideo, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { TransitionSeries, linearTiming } from '@remotion/transitions';
import { slide } from '@remotion/transitions/slide';
import { wipe } from '@remotion/transitions/wipe';
import { fade } from '@remotion/transitions/fade';
import { flip } from '@remotion/transitions/flip';
import { loadFont } from '@remotion/google-fonts/BeVietnamPro';

const { fontFamily: FONT } = loadFont('normal', { weights: ['900'], subsets: ['vietnamese', 'latin'] });

export type Scene = { loi: string; nguon: 'goc' | 'pexels' | 'anh'; tu?: number; den?: number; hinh: string; am: string; giay: number; mo?: { tren: number; duoi: number; trai?: number; phai?: number; viet?: string }[] };
export type Props = { canh: Scene[] };

const FPS = 30;
const TRANSITION_FRAMES = 10;           // khung chồng nhau khi chuyển cảnh
const PAUSE_SECONDS = 0.25;           // nghỉ sau mỗi câu
const sceneFrames = (c: Scene) => Math.round((c.giay + PAUSE_SECONDS) * FPS);
export const totalFrames = (p: Props) => p.canh.reduce((s, c) => s + sceneFrames(c), 0);

const TRANSITIONS = [slide({ direction: 'from-right' }), wipe({ direction: 'from-left' }), fade(), slide({ direction: 'from-bottom' }), flip(), wipe({ direction: 'from-top-right' })];

function SceneMedia({ c, i }: { c: Scene; i: number }) {
  const f = useCurrentFrame();
  const frames = sceneFrames(c) + TRANSITION_FRAMES;
  // Zoom chậm cho cảnh luôn chuyển động; video gốc phóng 1.35 neo trên để cắt phụ đề in cứng ở 3/4 khung.
  const z = interpolate(f, [0, frames], i % 2 ? [1.12, 1] : [1, 1.12]);
  const isOriginal = c.nguon === 'goc';
  const mediaStyle = { width: '100%', height: '100%', objectFit: 'cover' as const, transformOrigin: isOriginal ? '50% 0%' : '50% 50%', transform: `scale(${(isOriginal ? 1.35 : 1) * z})` };
  if (c.nguon === 'anh') return <AbsoluteFill style={{ backgroundColor: '#000', overflow: 'hidden' }}><Img src={staticFile(c.hinh)} style={{ width: '100%', height: '100%', objectFit: 'cover', filter: 'blur(40px) brightness(0.55)', transform: 'scale(1.2)' }} /><AbsoluteFill><Img src={staticFile(c.hinh)} style={{ ...mediaStyle, objectFit: 'contain' }} /></AbsoluteFill></AbsoluteFill>;
  // Đoạn gốc chỉ là đoạn đã xác nhận có sản phẩm: chậm lại tới 0.6x, còn thiếu thì lặp trong đoạn, không bao giờ chạy lố sang cảnh người.
  const clipSeconds = isOriginal ? Math.max(0.5, (c.den ?? (c.tu || 0) + 3) - (c.tu || 0)) : 0;
  const playbackRate = isOriginal ? Math.min(1, Math.max(0.6, clipSeconds / (frames / FPS))) : 1;
  const loopFrames = Math.max(1, Math.floor((clipSeconds / playbackRate) * FPS));
  const video = <OffthreadVideo src={staticFile(c.hinh)} muted playbackRate={playbackRate} startFrom={isOriginal ? Math.round((c.tu || 0) * FPS) : 0} style={mediaStyle} />;
  // Dải chữ in sẵn của video khách: làm mờ ngay trên khung đã phóng, cùng toạ độ với video nên luôn trùng chữ.
  const textBandsOverlay = c.mo?.length ? (
    <AbsoluteFill style={{ transformOrigin: mediaStyle.transformOrigin, transform: mediaStyle.transform, pointerEvents: 'none' }}>
      {c.mo.map((d, k) => d.viet && d.phai != null && d.trai != null
        // Làm lại: thay chữ gốc bằng nhãn tiếng Việt cùng chỗ, ôm sát chữ — không kẻ dải mờ ngang cả khung.
        ? <div key={k} style={{ position: 'absolute', left: `${d.trai * 100}%`, width: `${(d.phai - d.trai) * 100}%`, top: `${d.tren * 100}%`, height: `${(d.duoi - d.tren) * 100}%`, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10, background: 'rgba(255,255,255,.92)', color: '#111', fontWeight: 800, fontSize: 26, whiteSpace: 'nowrap', fontFamily: 'Be Vietnam Pro, sans-serif' }}>{d.viet}</div>
        : <div key={k} style={{ position: 'absolute', left: `${(d.trai ?? 0) * 100}%`, width: `${((d.phai ?? 1) - (d.trai ?? 0)) * 100}%`, top: `${d.tren * 100}%`, height: `${(d.duoi - d.tren) * 100}%`, backdropFilter: 'blur(22px)', WebkitBackdropFilter: 'blur(22px)', background: 'rgba(0,0,0,.15)' }} />)}
    </AbsoluteFill>
  ) : null;
  return (
    <AbsoluteFill style={{ backgroundColor: '#000', overflow: 'hidden' }}>
      {isOriginal ? <Loop durationInFrames={loopFrames}>{video}</Loop> : video}
      {textBandsOverlay}
      <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0) 50%, rgba(0,0,0,.5) 100%)' }} />
    </AbsoluteFill>
  );
}

// Chia lời thành cụm 2-3 chữ như phụ đề TikTok; thời gian chia theo độ dài chữ (tiếng Việt mỗi chữ ≈ một âm tiết).
function chunkWords(loi: string) {
  const words = loi.replace(/\s+/g, ' ').trim().split(' ');
  const groups: string[][] = [];
  for (let k = 0; k < words.length;) {
    const n = words.length - k === 4 ? 2 : Math.min(3, words.length - k);
    groups.push(words.slice(k, k + n)); k += n;
  }
  return groups;
}

function Subtitle({ loi, giay }: { loi: string; giay: number }) {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const chunks = chunkWords(loi);
  const wordWeight = (w: string) => 1 + w.replace(/[^\p{L}\p{N}]/gu, '').length * 0.08 + (/[,.!?…]$/.test(w) ? 0.6 : 0);
  const totalWeight = chunks.flat().reduce((s, w) => s + wordWeight(w), 0);
  const framesPerWeight = (giay * fps) / totalWeight;
  let cursor = 0, ci = chunks.length - 1, wi = 0, popStart = 0;
  outer: for (let a = 0; a < chunks.length; a++) {
    const chunkStart = cursor;
    for (let b = 0; b < chunks[a].length; b++) {
      const wordEnd = cursor + wordWeight(chunks[a][b]) * framesPerWeight;
      if (f < wordEnd) { ci = a; wi = b; popStart = chunkStart; break outer; }
      cursor = wordEnd;
    }
    if (a === chunks.length - 1) { ci = a; wi = chunks[a].length - 1; popStart = chunkStart; }
  }
  const pop = spring({ frame: f - popStart, fps, config: { damping: 12, stiffness: 220 } });
  return (
    <AbsoluteFill style={{ justifyContent: 'flex-start', alignItems: 'center', paddingTop: 1280 * 0.62, paddingInline: 40 }}>
      <div style={{ display: 'flex', flexWrap: 'nowrap', justifyContent: 'center', gap: '6px 14px', transform: `scale(${0.7 + pop * 0.3})`,
        fontFamily: FONT, fontWeight: 900, fontSize: 64, whiteSpace: 'nowrap', lineHeight: 1.12, textTransform: 'uppercase', letterSpacing: -0.5 }}>
        {chunks[ci].map((w, k) => (
          <span key={k} style={{ position: 'relative', padding: '2px 14px', borderRadius: 16,
            background: k === wi ? '#FFE135' : 'transparent', color: k === wi ? '#111' : '#fff',
            transform: k === wi ? 'rotate(-2deg) scale(1.06)' : 'none',
            WebkitTextStroke: k === wi ? '0' : '10px #000', paintOrder: 'stroke fill',
            textShadow: k === wi ? 'none' : '0 6px 0 rgba(0,0,0,.55)', boxShadow: k === wi ? '0 6px 0 rgba(0,0,0,.45)' : 'none' }}>{w}</span>
        ))}
      </div>
    </AbsoluteFill>
  );
}

export const Reup = ({ canh }: Props) => {
  let frameOffset = 0;
  return (
    <AbsoluteFill style={{ backgroundColor: '#000' }}>
      <TransitionSeries>
        {canh.flatMap((c, i) => {
          const sceneElements = [
            <TransitionSeries.Sequence key={`c${i}`} durationInFrames={sceneFrames(c) + (i < canh.length - 1 ? TRANSITION_FRAMES : 0)}>
              <SceneMedia c={c} i={i} />
            </TransitionSeries.Sequence>,
          ];
          if (i < canh.length - 1) sceneElements.push(<TransitionSeries.Transition key={`t${i}`} presentation={TRANSITIONS[i % TRANSITIONS.length]} timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })} />);
          return sceneElements;
        })}
      </TransitionSeries>
      {canh.map((c, i) => {
        const from = frameOffset; frameOffset += sceneFrames(c);
        return (
          <Sequence key={`a${i}`} from={from} durationInFrames={sceneFrames(c)}>
            <Audio src={staticFile(c.am)} />
            <Subtitle loi={c.loi} giay={c.giay} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
