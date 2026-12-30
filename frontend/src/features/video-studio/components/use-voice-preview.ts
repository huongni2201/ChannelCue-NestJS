import { useCallback, useEffect, useRef, useState } from "react";
import { call, rel } from "../api";

export const SAMPLE_TEXT = "Chào bạn, hôm nay shop có ưu đãi mới, ghé xem thử nhé.";

/** Nghe thử một giọng; mỗi lúc chỉ một giọng được tải hoặc phát. `active` là tên giọng đó. */
export function useVoicePreview() {
  const [active, setActive] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const audio = useRef<HTMLAudioElement | null>(null);
  const turn = useRef(0);

  const stop = useCallback(() => {
    turn.current++;
    audio.current?.pause();
    audio.current = null;
    setActive("");
    setLoading(false);
  }, []);
  useEffect(() => () => { turn.current++; audio.current?.pause(); }, []);

  const play = useCallback(async (voice: string, text = SAMPLE_TEXT) => {
    stop();
    const mine = turn.current;
    setError("");
    setActive(voice);
    setLoading(true);
    try {
      const { url } = await call<{ url: string }>("voices/preview", { voice, text });
      if (mine !== turn.current) return;
      const player = new Audio(rel(url));
      audio.current = player;
      player.onended = () => { if (mine === turn.current) stop(); };
      await player.play();
      if (mine === turn.current) setLoading(false);
    } catch (e) {
      // Bấm dừng giữa lúc tải thì play() cũng báo lỗi: bỏ qua.
      if (mine !== turn.current) return;
      stop();
      setError(e instanceof Error ? e.message : "Không phát được giọng đọc");
    }
  }, [stop]);

  return { active, loading, error, play, stop };
}
