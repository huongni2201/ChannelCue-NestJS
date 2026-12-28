// Dựng thật một MP4 vài giây bằng Remotion + ffmpeg đi kèm: bắt lỗi mà test giả bộ dựng không thấy.
// Không gọi mạng. Cần `npm run build` trước và máy có Chrome.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dir = fs.mkdtempSync(path.join(tmpdir(), "cc-render-"));
const spec = path.join(dir, "spec.json"), out = path.join(dir, "out.mp4"), voice = path.join(dir, "voice.wav");
const ffmpeg = createRequire(import.meta.url)("ffmpeg-static") as string;
// Giọng thu sẵn (đường dựng video tải về): cảnh dài theo tệp này, không gọi TTS.
execFileSync(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "sine=duration=1.5", voice]);
fs.writeFileSync(spec, JSON.stringify({
  projectId: "smoke", format: "9:16", includeSubtitles: true, voiceover: false,
  pauseSeconds: 0, transitionStyle: "auto", scale: 1.5,
  scenes: [
    { id: "1", duration: 1, narration: "Cảnh đầu", mediaType: "none" },
    { id: "2", duration: 1, narration: "Cảnh cuối", mediaType: "none", audioFile: voice, still: true },
  ],
}));
try {
  execFileSync(process.execPath, [path.join(root, "dist/backend/modules/video-studio/render-storyboard.mjs"), "--spec", spec, "--out", out],
    { cwd: path.join(root, "backend/modules/video-studio"), env: { ...process.env, VIDEO_STUDIO_DATA: dir }, stdio: "inherit", timeout: 600_000 });
  assert.ok(fs.statSync(out).size > 10_000, "MP4 rỗng hoặc quá nhỏ");
  const info = spawnSync(ffmpeg, ["-hide_banner", "-i", out], { encoding: "utf8" }).stderr;
  assert.match(info, /1080x1920/);
  assert.match(info, /Audio: aac/);
  assert.match(info, /Duration: 00:00:02\.[5-9]/); // cảnh 1 dài 1s, cảnh 2 theo giọng 1,5s
  console.log("Passed real render");
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
