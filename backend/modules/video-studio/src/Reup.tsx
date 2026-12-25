import { AbsoluteFill, Audio, Img, Loop, OffthreadVideo, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { TransitionSeries, linearTiming } from '@remotion/transitions';
import { slide } from '@remotion/transitions/slide';
import { wipe } from '@remotion/transitions/wipe';
import { fade } from '@remotion/transitions/fade';
import { flip } from '@remotion/transitions/flip';
import { loadFont } from '@remotion/google-fonts/BeVietnamPro';

const { fontFamily: FONT } = loadFont('normal', { weights: ['900'], subsets: ['vietnamese', 'latin'] });

export type Scene = {
  loi: string;
  nguon: 'goc' | 'pexels' | 'anh' | 'clip' | 'nen';
  tu?: number;
  den?: number;
  hinh: string;
  am?: string;
  giay: number;
  clipGiay?: number;
  mo?: { tren: number; duoi: number; trai?: number; phai?: number; viet?: string }[];
};
export type Props = {
  canh: Scene[];
  dinhDang?: '9:16' | '1:1' | '16:9';
  chenPhuDe?: boolean;
  logo?: string;
  nghiGiay?: number;
  kieuChuyen?: 'auto' | 'fade' | 'slide' | 'wipe' | 'none';
  hookText?: string;
  giuTiengClip?: boolean;
};

const FPS = 30;
const TRANSITION_FRAMES = 10;           // khung chồng nhau tối đa khi chuyển cảnh
const DEFAULT_PAUSE_SECONDS = 0.25;     // nghỉ sau mỗi câu
const sceneFrames = (c: Scene, pauseSeconds = DEFAULT_PAUSE_SECONDS) => Math.max(12, Math.round((c.giay + pauseSeconds) * FPS));
const transitionFramesBetween = (a: Scene, b: Scene, kieuChuyen?: Props['kieuChuyen'], pauseSeconds = DEFAULT_PAUSE_SECONDS) => {
  if (kieuChuyen === 'none') return 0;
  const maxSafe = Math.floor(Math.min(sceneFrames(a, pauseSeconds), sceneFrames(b, pauseSeconds)) / 3);
  return Math.max(0, Math.min(TRANSITION_FRAMES, maxSafe));
};
export const totalFrames = (p: Props) => {
  const pause = p.nghiGiay ?? DEFAULT_PAUSE_SECONDS;
  return p.canh.reduce((s, c) => s + sceneFrames(c, pause), 0);
};

const TRANSITIONS = [slide({ direction: 'from-right' }), wipe({ direction: 'from-left' }), fade(), slide({ direction: 'from-bottom' }), flip(), wipe({ direction: 'from-top-right' })];

function pickTransition(i: number, kieuChuyen?: Props['kieuChuyen']) {
  if (kieuChuyen === 'fade') return fade();
  if (kieuChuyen === 'slide') return slide({ direction: 'from-right' });
  if (kieuChuyen === 'wipe') return wipe({ direction: 'from-left' });
  return TRANSITIONS[i % TRANSITIONS.length];
}

function SceneMedia({ c, i, frames, giuTieng }: { c: Scene; i: number; frames: number; giuTieng?: boolean }) {
  const f = useCurrentFrame();
  // Zoom chậm cho cảnh luôn chuyển động; video gốc phóng 1.35 neo trên để cắt phụ đề in cứng ở 3/4 khung.
  const z = interpolate(f, [0, Math.max(1, frames)], i % 2 ? [1.12, 1] : [1, 1.12]);
  const isOriginal = c.nguon === 'goc';
  const mediaStyle = { width: '100%', height: '100%', objectFit: 'cover' as const, transformOrigin: isOriginal ? '50% 0%' : '50% 50%', transform: `scale(${(isOriginal ? 1.35 : 1) * z})` };
  if (c.nguon === 'nen' || !c.hinh) {
    return (
      <AbsoluteFill style={{ background: 'radial-gradient(circle at 30% 25%, #234733 0%, #122119 65%, #0c1410 100%)', overflow: 'hidden' }} />
    );
  }
  if (c.nguon === 'anh') return <AbsoluteFill style={{ backgroundColor: '#000', overflow: 'hidden' }}><Img src={staticFile(c.hinh)} style={{ width: '100%', height: '100%', objectFit: 'cover', filter: 'blur(40px) brightness(0.55)', transform: 'scale(1.2)' }} /><AbsoluteFill><Img src={staticFile(c.hinh)} style={{ ...mediaStyle, objectFit: 'contain' }} /></AbsoluteFill></AbsoluteFill>;
  // Đoạn gốc chỉ là đoạn đã xác nhận có sản phẩm: chậm lại tới 0.6x, còn thiếu thì lặp trong đoạn, không bao giờ chạy lố sang cảnh người.
  const targetSec = frames / FPS;
  const clipSeconds = isOriginal ? Math.max(0.5, (c.den ?? (c.tu || 0) + 3) - (c.tu || 0)) : (c.clipGiay && c.clipGiay > 0.3 ? c.clipGiay : 0);
  const playbackRate = isOriginal
    ? Math.min(1, Math.max(0.6, clipSeconds / targetSec))
    : clipSeconds > 0 && clipSeconds < targetSec
      ? Math.min(1, Math.max(0.75, clipSeconds / targetSec))
      : 1;
  const loopFrames = clipSeconds > 0 ? Math.max(1, Math.floor((clipSeconds / playbackRate) * FPS)) : 0;
  const shouldLoop = isOriginal || (loopFrames > 0 && loopFrames < frames - 2);
  const video = <OffthreadVideo src={staticFile(c.hinh)} muted={!(giuTieng && c.nguon === 'clip' && !c.am)} playbackRate={playbackRate} startFrom={isOriginal ? Math.round((c.tu || 0) * FPS) : 0} style={mediaStyle} />;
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
      {shouldLoop ? <Loop durationInFrames={loopFrames}>{video}</Loop> : video}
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
  const { fps, height } = useVideoConfig();
  if (!loi.trim()) return null;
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
  const fontSize = height <= 720 ? 44 : 60;
  return (
    <AbsoluteFill style={{ justifyContent: 'flex-start', alignItems: 'center', paddingTop: Math.round(height * 0.68), paddingInline: 40 }}>
      <div style={{ display: 'flex', flexWrap: 'nowrap', justifyContent: 'center', gap: '6px 14px', transform: `scale(${0.7 + pop * 0.3})`,
        fontFamily: FONT, fontWeight: 900, fontSize, whiteSpace: 'nowrap', lineHeight: 1.12, textTransform: 'uppercase', letterSpacing: -0.5 }}>
        {chunks[ci].map((w, k) => (
          <span key={k} style={{ position: 'relative', padding: '2px 14px', borderRadius: 16,
            background: k === wi ? '#FFE135' : 'transparent', color: k === wi ? '#111' : '#fff',
            transform: k === wi ? 'rotate(-2deg) scale(1.06)' : 'none',
            WebkitTextStroke: k === wi ? '0' : '8px #000', paintOrder: 'stroke fill',
            textShadow: k === wi ? 'none' : '0 6px 0 rgba(0,0,0,.55)', boxShadow: k === wi ? '0 6px 0 rgba(0,0,0,.45)' : 'none' }}>{w}</span>
        ))}
      </div>
    </AbsoluteFill>
  );
}

function HookBanner({ text }: { text: string }) {
  const f = useCurrentFrame();
  const { fps, height } = useVideoConfig();
  const pop = spring({ frame: f, fps, config: { damping: 12, stiffness: 200 } });
  const fontSize = Math.round((height <= 720 ? 44 : 60) * 1.4);
  return (
    <AbsoluteFill style={{ pointerEvents: 'none', justifyContent: 'flex-start', alignItems: 'center', paddingTop: Math.round(height * 0.2), paddingInline: 48 }}>
      <div
        style={{
          fontFamily: FONT,
          fontWeight: 900,
          fontSize,
          lineHeight: 1.08,
          textAlign: 'center',
          textTransform: 'uppercase',
          letterSpacing: -1,
          color: '#FFE135',
          WebkitTextStroke: '10px #000',
          paintOrder: 'stroke fill',
          textShadow: '0 8px 0 rgba(0,0,0,.6)',
          transform: `scale(${0.65 + pop * 0.35})`,
          opacity: pop,
        }}
      >
        {text}
      </div>
    </AbsoluteFill>
  );
}

export const Reup = ({ canh, chenPhuDe = true, logo, nghiGiay, kieuChuyen = 'auto', hookText, giuTiengClip }: Props) => {
  const pause = nghiGiay ?? DEFAULT_PAUSE_SECONDS;
  let frameOffset = 0;
  return (
    <AbsoluteFill style={{ backgroundColor: '#000' }}>
      <TransitionSeries>
        {canh.flatMap((c, i) => {
          const nextTr = i < canh.length - 1 ? transitionFramesBetween(c, canh[i + 1], kieuChuyen, pause) : 0;
          const seqFrames = sceneFrames(c, pause) + nextTr;
          const sceneElements = [
            <TransitionSeries.Sequence key={`c${i}`} durationInFrames={seqFrames}>
              <SceneMedia c={c} i={i} frames={seqFrames} giuTieng={giuTiengClip} />
            </TransitionSeries.Sequence>,
          ];
          if (i < canh.length - 1 && nextTr > 0) {
            sceneElements.push(
              <TransitionSeries.Transition
                key={`t${i}`}
                presentation={pickTransition(i, kieuChuyen)}
                timing={linearTiming({ durationInFrames: nextTr })}
              />,
            );
          }
          return sceneElements;
        })}
      </TransitionSeries>
      {canh.map((c, i) => {
        const dur = sceneFrames(c, pause);
        const from = frameOffset; frameOffset += dur;
        return (
          <Sequence key={`a${i}`} from={from} durationInFrames={dur}>
            {c.am ? <Audio src={staticFile(c.am)} /> : null}
            {chenPhuDe && c.loi ? <Subtitle loi={c.loi} giay={c.giay} /> : null}
          </Sequence>
        );
      })}
      {hookText?.trim() ? (
        <Sequence from={0} durationInFrames={90}>
          <HookBanner text={hookText.trim()} />
        </Sequence>
      ) : null}
      {logo ? (
        <AbsoluteFill style={{ pointerEvents: 'none', padding: 28, alignItems: 'flex-end', justifyContent: 'flex-start' }}>
          <Img src={staticFile(logo)} style={{ maxWidth: 110, maxHeight: 72, objectFit: 'contain', filter: 'drop-shadow(0 2px 8px rgba(0,0,0,0.45))' }} />
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};
