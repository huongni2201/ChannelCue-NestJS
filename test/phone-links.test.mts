import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { startMainServer } from "./helpers/main-server.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import { bindPublicOrigin } from "../dist/backend/modules/chat-hub/public-api.mjs";
import { createPhoneLink, phoneFile, postOfPhoneLink, revokePhoneLinks } from "../dist/backend/modules/social/social/phone-links.js";
import { createPost, markPosted } from "../dist/backend/modules/social/social/posts.js";

const video = { name: "v.mp4", type: "video/mp4", dataUrl: "", url: "/media/v.mp4" };
const seed = (extra = {}) => createPost({ content: "Caption", contentType: "video", format: "reel", media: [video], manual: [{ channel: "tiktok" }], status: "review", ...extra });
const tokenOf = (url: string) => url.split("/").pop()!;

test("mã điện thoại: mở đúng một bài, hết hạn, hủy và tạo lại thì mã cũ tắt", withTestDb(async () => {
  await initializeStore();
  getDb().posts = [];
  const post = seed();
  assert.throws(() => createPhoneLink(post.id), /địa chỉ HTTPS/);
  const unbind = bindPublicOrigin(() => "https://app.example");
  try {
    const now = Date.now();
    const first = createPhoneLink(post.id, "Caption đã sửa", now);
    assert.match(first.url, /^https:\/\/app\.example\/phone\/[\w-]{32}$/);
    assert.equal(postOfPhoneLink(tokenOf(first.url), now)?.content, "Caption đã sửa");
    assert.equal(postOfPhoneLink(tokenOf(first.url), now + 30 * 60_000), undefined);
    const second = createPhoneLink(post.id);
    assert.equal(postOfPhoneLink(tokenOf(first.url)), undefined);
    assert.equal(postOfPhoneLink("x".repeat(32)), undefined);
    revokePhoneLinks(post.id);
    assert.equal(postOfPhoneLink(tokenOf(second.url)), undefined);

    const third = createPhoneLink(post.id);
    Object.assign(post, { rejected: true, status: "draft" });
    assert.equal(postOfPhoneLink(tokenOf(third.url)), undefined);

    assert.throws(() => createPhoneLink(seed({ media: [], format: "status" }).id), /cần một video/);
    const done = seed();
    markPosted(done.id, "tiktok");
    assert.throws(() => createPhoneLink(done.id), /không còn kênh/);
    assert.equal(phoneFile({ ...post, media: [{ ...video, url: "https://x.example/a.mp4" }] } as never, 0), undefined);
  } finally { unbind(); await flushDb(); }
}));

test("qua Internet: chỉ xem được bài của mã, chữ được thoát, báo đã đăng một lần", withTestDb(async () => {
  await initializeStore();
  const before = process.env.BACKEND_URL;
  process.env.BACKEND_URL = "https://app.example";
  const server = await startMainServer();
  if (before === undefined) delete process.env.BACKEND_URL; else process.env.BACKEND_URL = before;
  const outside = { "cf-connecting-ip": "203.0.113.9" };
  const local = async (method: string, url: string, body?: unknown) => (await fetch(server.base + url, { method, body: body === undefined ? undefined : JSON.stringify(body) })).json() as Promise<any>;
  try {
    const bytes = new Uint8Array(5000).fill(7);
    const file = await (await fetch(server.base + "/api/media/file", { method: "POST", headers: { "content-type": "video/mp4" }, body: bytes })).json() as { url: string; type: string };
    const post = await local("POST", "/api/posts/content", { content: `<script>alert(1)</script> & "giá"`, contentType: "video", channels: ["tiktok"], media: [{ name: "v", ...file }] });
    const link = await local("POST", `/api/posts/${post.id}/phone-link`, {});
    const phone = new URL(link.url).pathname;

    const page = await fetch(server.base + phone, { headers: outside });
    const html = await page.text();
    assert.equal(page.status, 200);
    assert.ok(!html.includes("<script>alert(1)"));
    assert.match(page.headers.get("cache-control")!, /no-store/);
    assert.match(page.headers.get("content-security-policy")!, /default-src 'none'/);
    const part = await fetch(server.base + phone + "/file/0", { headers: { ...outside, range: "bytes=0-9" } });
    assert.deepEqual([part.status, (await part.arrayBuffer()).byteLength], [206, 10]);
    assert.equal((await fetch(server.base + phone + "/file/9", { headers: outside })).status, 404);
    assert.equal((await fetch(server.base + file.url, { headers: outside })).status, 403);
    assert.equal((await fetch(`${server.base}/api/posts/${post.id}/phone-link`, { method: "POST", headers: outside, body: "{}" })).status, 403);

    const report = (channel: string) => fetch(server.base + phone + "/posted", { method: "POST", headers: { ...outside, origin: "https://app.example" }, body: JSON.stringify({ channel }) });
    assert.equal((await report("instagram")).status, 400);
    assert.equal((await report("tiktok")).status, 200);
    assert.equal((await report("tiktok")).status, 400);
    assert.match(await (await fetch(server.base + phone, { headers: outside })).text(), /Đã đăng TikTok<\/p>/);
    await local("DELETE", `/api/posts/${post.id}/phone-link`);
    assert.equal((await fetch(server.base + phone, { headers: outside })).status, 404);
    assert.equal((await report("tiktok")).status, 404);
  } finally { await server.close(); await flushDb(); }
}));
