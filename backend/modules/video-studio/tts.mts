// Giọng đọc cho Video Studio bằng Edge TTS (miễn phí, cần mạng; văn bản lời thoại được gửi tới dịch vụ của Microsoft).
// Lỗi ở đâu thì trả false/throw ở đó, để render-storyboard quay về thời lượng ước lượng của cảnh.
import fs from 'node:fs';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const VOICES: Record<string, string> = { vi: 'vi-VN-HoaiMyNeural', en: 'en-US-AriaNeural' };

export const voiceFor = (lang?: string): string => VOICES[String(lang || 'vi').slice(0, 2)] ?? VOICES.vi;

export async function openVoice(lang?: string): Promise<MsEdgeTTS> {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voiceFor(lang), OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  return tts;
}

/** Markdown/emoji làm giọng đọc đọc thành tiếng lạ; bỏ ký hiệu rồi đọc. */
const speakable = (text: string) => text.replace(/[*_#`~>|]/g, ' ').replace(/\p{Extended_Pictographic}/gu, ' ').replace(/\s+/g, ' ').trim();

/** Đọc `text` ra file mp3. Trả false khi không có gì để đọc hoặc dịch vụ lỗi. */
export async function speak(tts: MsEdgeTTS, text: string, outFile: string): Promise<boolean> {
  const clean = speakable(text);
  if (!clean) return false;
  try {
    const { audioStream } = tts.toStream(clean);
    const chunks: Buffer[] = [];
    for await (const chunk of audioStream) chunks.push(Buffer.from(chunk));
    const audio = Buffer.concat(chunks);
    if (!audio.length) return false;
    fs.writeFileSync(outFile, audio);
    return true;
  } catch {
    return false;
  }
}
