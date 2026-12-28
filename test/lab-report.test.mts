// Video Lab đọc báo cáo rea-video: AI viết kịch bản phải thấy mốc cảnh và chữ trên màn hình.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const root = mkdtempSync(path.join(os.tmpdir(), "cc-lab-report-"));
process.env.REVID_DATA_DIR ||= path.join(root, "data");
after(() => rmSync(root, { recursive: true, force: true }));

const { readReport } = await import("../dist/backend/modules/social/ai/lab.js");

function report(name: string, files: Record<string, string>) {
  const dir = path.join(root, name);
  mkdirSync(path.join(dir, "video"), { recursive: true });
  for (const [file, text] of Object.entries(files)) writeFileSync(path.join(dir, file), text);
  return dir;
}

test("Lab: tóm tắt gộp kết luận, mốc cảnh, chữ, âm thanh, nội dung theo đúng thứ tự", () => {
  const out = report("full", {
    "VIDEO.md": "# src.mp4\n\nKET LUAN\n\n## Next steps\n\nBUOC TIEP\n\n## Map\n\nMUC LUC\n",
    "video/content.md": "NOI DUNG",
    "video/sound.md": "AM THANH",
    "video/packaging.md": "CHU TREN HINH",
    "video/timeline.md": "MOC CANH",
    "video/remake.md": "DUNG LAI",
    "breakdown.json": JSON.stringify({ source: { duration: 9 }, shots: [{}, {}, {}] }),
  });
  const { summary, meta } = readReport(out);
  assert.match(summary, /KET LUAN[\s\S]*MOC CANH[\s\S]*CHU TREN HINH[\s\S]*AM THANH[\s\S]*NOI DUNG/);
  assert.doesNotMatch(summary, /BUOC TIEP|MUC LUC|DUNG LAI/);
  assert.deepEqual(meta, { duration: 9, shots: 3 });
});

test("Lab: báo cáo chỉ có VIDEO.md, thiếu breakdown.json vẫn đọc được", () => {
  const { summary, meta } = readReport(report("old", { "VIDEO.md": "# cu\n\nTOAN BO" }));
  assert.equal(summary, "# cu\n\nTOAN BO");
  assert.equal(meta, undefined);
});
