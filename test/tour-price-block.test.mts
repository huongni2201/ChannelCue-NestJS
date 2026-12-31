import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";

const { openDatabase } = await import("../dist/backend/modules/chat-hub/database.mjs");
const { KnowledgeBase, PRICE_LIST_NAME } = await import("../dist/backend/modules/chat-hub/domain/knowledge-base.mjs");
const { bindTourPrices, tourPriceBlock } = await import("../dist/backend/modules/chat-hub/public-api.mjs");

test("bảng giá tour đi vào prompt viết bài, đổi theo tài liệu đã lưu", withTestDb(async () => {
  const kb = new KnowledgeBase(await openDatabase());
  const unbind = bindTourPrices(() => kb.priceList);
  try {
    assert.equal(tourPriceBlock(), "");
    await kb.save(PRICE_LIST_NAME, "tour Đại Lý 4N4Đ từ 7.390.000đ");
    assert.match(tourPriceBlock(new Date("2026-12-31T03:00:00Z")), /hôm nay 31\/12\/2026[\s\S]*7\.390\.000đ/);
    await kb.remove(PRICE_LIST_NAME);
    assert.equal(tourPriceBlock(), "");
  } finally { unbind(); }
}));
