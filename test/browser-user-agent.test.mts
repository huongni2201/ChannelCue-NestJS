import { test } from "node:test";
import assert from "node:assert/strict";
import { realUserAgent } from "../dist/backend/modules/social/accounts/profiles.js";

test("User-Agent chế độ ẩn: số bản dạng rút gọn major.0.0.0 như Chrome thật", () => {
  assert.match(realUserAgent(), /Chrome\/\d+\.0\.0\.0 Safari\/537\.36$/);
});
