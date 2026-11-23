import { AbsoluteFill, Audio, Img, Loop, OffthreadVideo, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { TransitionSeries, linearTiming } from '@remotion/transitions';
import { slide } from '@remotion/transitions/slide';
import { wipe } from '@remotion/transitions/wipe';
import { fade } from '@remotion/transitions/fade';
import { flip } from '@remotion/transitions/flip';
import { loadFont } from '@remotion/google-fonts/BeVietnamPro';

const { fontFamily: FONT } = loadFont('normal', { weights: ['900'], subsets: ['vietnamese', 'latin'] });

export type Canh = { loi: string; nguon: 'goc' | 'pexels' | 'anh'; tu?: number; den?: number; hinh: string; am: string; giay: number; mo?: { tren: number; duoi: number; trai?: number; phai?: number; viet?: string }[] };
export type Props = { canh: Canh[] };

const FPS = 30;
const CHUYEN = 10;           // khung chồng nhau khi chuyển cảnh
const NGHI = 0.25;           // nghỉ sau mỗi câu
const khung = (c: Canh) => Math.round((c.giay + NGHI) * FPS);
export const tongKhung = (p: Props) => p.canh.reduce((s, c) => s + khung(c), 0);

const KIEU = [slide({ direction: 'from-right' }), wipe({ direction: 'from-left' }), fade(), slide({ direction: 'from-bottom' }), flip(), wipe({ direction: 'from-top-right' })];

function Hinh({ c, i }: { c: Canh; i: number }) {
  const f = useCurrentFrame();
  const dai = khung(c) + CHUYEN;
  // Zoom chậm cho cảnh luôn chuyển động; video gốc phóng 1.35 neo trên để cắt phụ đề in cứng ở 3/4 khung.
  const z = interpolate(f, [0, dai], i % 2 ? [1.12, 1] : [1, 1.12]);
  const goc = c.nguon === 'goc';
  const kieu = { width: '100%', height: '100%', objectFit: 'cover' as const, transformOrigin: goc ? '50% 0%' : '50% 50%', transform: `scale(${(goc ? 1.35 : 1) * z})` };
  if (c.nguon === 'anh') return <AbsoluteFill style={{ backgroundColor: '#000', overflow: 'hidden' }}><Img src={staticFile(c.hinh)} style={{ width: '100%', height: '100%', objectFit: 'cover', filter: 'blur(40px) brightness(0.55)', transform: 'scale(1.2)' }} /><AbsoluteFill><Img src={staticFile(c.hinh)} style={{ ...kieu, objectFit: 'contain' }} /></AbsoluteFill></AbsoluteFill>;
  // Đoạn gốc chỉ là đoạn đã xác nhận có sản phẩm: chậm lại tới 0.6x, còn thiếu thì lặp trong đoạn, không bao giờ chạy lố sang cảnh người.
  const doan = goc ? Math.max(0.5, (c.den ?? (c.tu || 0) + 3) - (c.tu || 0)) : 0;
  const toc = goc ? Math.min(1, Math.max(0.6, doan / (dai / FPS))) : 1;
  const vongKhung = Math.max(1, Math.floor((doan / toc) * FPS));
  const video = <OffthreadVideo src={staticFile(c.hinh)} muted playbackRate={toc} startFrom={goc ? Math.round((c.tu || 0) * FPS) : 0} style={kieu} />;
  // Dải chữ in sẵn của video khách: làm mờ ngay trên khung đã phóng, cùng toạ độ với video nên luôn trùng chữ.
  const mo = c.mo?.length ? (
    <AbsoluteFill style={{ transformOrigin: kieu.transformOrigin, transform: kieu.transform, pointerEvents: 'none' }}>
      {c.mo.map((d, k) => d.viet && d.phai != null && d.trai != null
        // Làm lại: thay chữ gốc bằng nhãn tiếng Việt cùng chỗ, ôm sát chữ — không kẻ dải mờ ngang cả khung.
        ? <div key={k} style={{ position: 'absolute', left: `${d.trai * 100}%`, width: `${(d.phai - d.trai) * 100}%`, top: `${d.tren * 100}%`, height: `${(d.duoi - d.tren) * 100}%`, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10, background: 'rgba(255,255,255,.92)', color: '#111', fontWeight: 800, fontSize: 26, whiteSpace: 'nowrap', fontFamily: 'Be Vietnam Pro, sans-serif' }}>{d.viet}</div>
        : <div key={k} style={{ position: 'absolute', left: `${(d.trai ?? 0) * 100}%`, width: `${((d.phai ?? 1) - (d.trai ?? 0)) * 100}%`, top: `${d.tren * 100}%`, height: `${(d.duoi - d.tren) * 100}%`, backdropFilter: 'blur(22px)', WebkitBackdropFilter: 'blur(22px)', background: 'rgba(0,0,0,.15)' }} />)}
    </AbsoluteFill>
  ) : null;
  return (
    <AbsoluteFill style={{ backgroundColor: '#000', overflow: 'hidden' }}>
      {goc ? <Loop durationInFrames={vongKhung}>{video}</Loop> : video}
      {mo}
      <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0) 50%, rgba(0,0,0,.5) 100%)' }} />
    </AbsoluteFill>
  );
}

// Chia lời thành cụm 2-3 chữ như phụ đề TikTok; thời gian chia theo độ dài chữ (tiếng Việt mỗi chữ ≈ một âm tiết).
function cum(loi: string) {
  const chu = loi.replace(/\s+/g, ' ').trim().split(' ');
  const ra: string[][] = [];
  for (let k = 0; k < chu.length;) {
    const n = chu.length - k === 4 ? 2 : Math.min(3, chu.length - k);
    ra.push(chu.slice(k, k + n)); k += n;
  }
  return ra;
}

function PhuDe({ loi, giay }: { loi: string; giay: number }) {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cac = cum(loi);
  const nang = (w: string) => 1 + w.replace(/[^\p{L}\p{N}]/gu, '').length * 0.08 + (/[,.!?…]$/.test(w) ? 0.6 : 0);
  const tong = cac.flat().reduce((s, w) => s + nang(w), 0);
  const kf = (giay * fps) / tong;
  let mo = 0, ci = cac.length - 1, wi = 0, batDau = 0;
  outer: for (let a = 0; a < cac.length; a++) {
    const dauCum = mo;
    for (let b = 0; b < cac[a].length; b++) {
      const het = mo + nang(cac[a][b]) * kf;
      if (f < het) { ci = a; wi = b; batDau = dauCum; break outer; }
      mo = het;
    }
    if (a === cac.length - 1) { ci = a; wi = cac[a].length - 1; batDau = dauCum; }
  }
  const pop = spring({ frame: f - batDau, fps, config: { damping: 12, stiffness: 220 } });
  return (
    <AbsoluteFill style={{ justifyContent: 'flex-start', alignItems: 'center', paddingTop: 1280 * 0.62, paddingInline: 40 }}>
      <div style={{ display: 'flex', flexWrap: 'nowrap', justifyContent: 'center', gap: '6px 14px', transform: `scale(${0.7 + pop * 0.3})`,
        fontFamily: FONT, fontWeight: 900, fontSize: 64, whiteSpace: 'nowrap', lineHeight: 1.12, textTransform: 'uppercase', letterSpacing: -0.5 }}>
        {cac[ci].map((w, k) => (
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
  let bd = 0;
  return (
    <AbsoluteFill style={{ backgroundColor: '#000' }}>
      <TransitionSeries>
        {canh.flatMap((c, i) => {
          const ra = [
            <TransitionSeries.Sequence key={`c${i}`} durationInFrames={khung(c) + (i < canh.length - 1 ? CHUYEN : 0)}>
              <Hinh c={c} i={i} />
            </TransitionSeries.Sequence>,
          ];
          if (i < canh.length - 1) ra.push(<TransitionSeries.Transition key={`t${i}`} presentation={KIEU[i % KIEU.length]} timing={linearTiming({ durationInFrames: CHUYEN })} />);
          return ra;
        })}
      </TransitionSeries>
      {canh.map((c, i) => {
        const tu = bd; bd += khung(c);
        return (
          <Sequence key={`a${i}`} from={tu} durationInFrames={khung(c)}>
            <Audio src={staticFile(c.am)} />
            <PhuDe loi={c.loi} giay={c.giay} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
