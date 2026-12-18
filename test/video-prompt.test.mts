import assert from "node:assert/strict";
import { test } from "node:test";
import {
  VIDEO_STORYBOARD_DIRECTOR_PREFIX,
  buildVideoGenerationPrompt,
  withVideoDirectorSystemPrompt,
} from "../dist/backend/infrastructure/video-prompt.js";

test("withVideoDirectorSystemPrompt đặt tiền tố đạo diễn ở đầu trước hướng dẫn gốc", () => {
  const base = "Bạn là đạo diễn storyboard.";
  const out = withVideoDirectorSystemPrompt(base);
  assert.ok(out.startsWith(VIDEO_STORYBOARD_DIRECTOR_PREFIX));
  assert.ok(out.endsWith(base));
  assert.ok(out.indexOf(VIDEO_STORYBOARD_DIRECTOR_PREFIX) < out.indexOf(base));
});

test("buildVideoGenerationPrompt đặt quy chuẩn đạo diễn ở đầu, theo sau là prompt nội dung", () => {
  const content = "Slow push-in on a ceramic coffee cup on a wooden table.";
  const out = buildVideoGenerationPrompt(content, {
    duration: 6,
    aspectRatio: "9:16",
    mode: "single",
    targetModel: "veo3",
  });

  const rulesIdx = out.indexOf("[DIRECTOR QUALITY & CONSISTENCY RULES");
  const contentMarkerIdx = out.indexOf("[CONTENT PROMPT]");
  const contentIdx = out.indexOf(content);

  assert.ok(rulesIdx >= 0, "phải có khối quy chuẩn đạo diễn");
  assert.ok(contentMarkerIdx > rulesIdx, "khối quy chuẩn phải nằm trước [CONTENT PROMPT]");
  assert.ok(contentIdx > contentMarkerIdx, "prompt nội dung phải nằm sau [CONTENT PROMPT]");
  assert.match(out, /dài khoảng 6 giây/);
  assert.match(out, /tỉ lệ khung hình 9:16/);
  assert.match(out, /Target Veo 3/);
});

test("buildVideoGenerationPrompt hỗ trợ chế độ image-to-video và storyboard-grid", () => {
  const i2v = buildVideoGenerationPrompt("Gentle dolly-in, steam rising.", {
    duration: 5,
    aspectRatio: "16:9",
    mode: "image-to-video",
    hasReferenceImage: true,
    targetModel: "kling",
  });
  assert.match(i2v, /Reference Lock \(Image-to-Video\)/);
  assert.match(i2v, /Target Kling/);

  const grid = buildVideoGenerationPrompt("Shot 1 (0-2s): Open box.", {
    duration: 15,
    aspectRatio: "9:16",
    mode: "storyboard-grid",
    hasReferenceImage: true,
    targetModel: "muse",
  });
  assert.match(grid, /Reference Lock \(Storyboard Grid\)/);
  assert.match(grid, /Target MuseAI/);
});
