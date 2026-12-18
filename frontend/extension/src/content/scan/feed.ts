import * as parse from "../fb-parse.ts";
import { detect } from "./detect.ts";
import { postBlocks, readPostEl, sleep } from "./dom.ts";
import { FEED_OPS, patchVars, pickOp, relay } from "./relay.ts";

/**
 * Lấy bài bằng GraphQL. Trả về `null` nếu không dùng được (để rơi về DOM),
 * hoặc `{skipped}` kèm lý do để hiện trong kết quả.
 */
async function harvestGraphql({ maxPosts = 30, keywords = [], requirePhone = false, maxPages = 2 }: any = {}) {
  const page = detect();
  if (page.platform !== "facebook") return null;

  let ops;
  try {
    ops = await relay("OPS", {}, 4000);
  } catch (err) {
    return { skipped: `không liên lạc được net-hook (${(err instanceof Error ? err.message : String(err))})` };
  }
  if (!Array.isArray(ops) || ops.length === 0) {
    return { skipped: "chưa học được operation nào — cuộn feed Facebook một lần rồi quét lại" };
  }
  const op = pickOp(ops, FEED_OPS);
  if (!op) {
    return {
      skipped: `chưa học được operation feed (đang biết: ${ops
        .map((o) => o.friendlyName)
        .slice(0, 6)
        .join(", ")})`,
    };
  }

  const collected: ReturnType<typeof parse.extractPosts> = [];
  let cursor = null;
  let pages = 0;
  let lastError = null;

  for (let i = 0; i < maxPages; i += 1) {
    const { vars } = patchVars(op.variables, { groupId: page.groupId, count: maxPosts, cursor });
    let r;
    try {
      r = await relay(
        "CALL",
        { friendlyName: op.friendlyName, docId: op.docId, variables: vars },
        30000,
      );
    } catch (err) {
      lastError = (err instanceof Error ? err.message : String(err));
      break;
    }
    if (!r || !r.ok) {
      lastError = (r?.errors || [r?.error || "lỗi không rõ"]).join("; ");
      break;
    }
    pages += 1;
    for (const p of parse.extractPosts(r.data)) {
      const dupe = collected.some(
        (x) =>
          (x.postUrl && p.postUrl && x.postUrl === p.postUrl) ||
          (!p.postUrl && x.text.slice(0, 80) === p.text.slice(0, 80)),
      );
      if (!dupe) collected.push(p);
    }
    const pi = parse.extractPageInfo(r.data).find((x) => x.endCursor);
    cursor = pi?.endCursor || null;
    if (!cursor || !pi?.hasNextPage || collected.length >= maxPosts) break;
    await sleep(800 + Math.random() * 700);
  }

  if (!collected.length) {
    return { skipped: lastError ? `GraphQL lỗi: ${lastError}` : "GraphQL không trả về bài nào" };
  }

  let posts = collected.slice(0, maxPosts);
  if (keywords?.length) {
    const kws: string[] = keywords.map((k: string) => String(k).toLowerCase().trim()).filter(Boolean);
    posts = posts.filter((p) => kws.some((k) => `${p.text} ${p.author}`.toLowerCase().includes(k)));
  }
  if (requirePhone) posts = posts.filter((p) => p.phones.length > 0);

  return {
    ok: true,
    kind: "harvest",
    via: "graphql",
    op: op.friendlyName,
    docId: op.docId,
    pages,
    page,
    scanned: collected.length,
    kept: posts.length,
    withPhone: posts.filter((p) => p.phones.length > 0).length,
    scrollRounds: 0,
    note: lastError ? `dừng sớm: ${lastError}` : null,
    posts,
  };
}

/* ------------------------------ HARVEST --------------------------------- */

/** Lấy bài trong feed nhóm/trang đang mở; tự cuộn để nạp thêm nếu được yêu cầu. */
export async function harvest({
  maxPosts = 30,
  scrollRounds = 0,
  keywords = [],
  requirePhone = false,
  engine = "auto",
}: any = {}) {
  // Ưu tiên GraphQL (nhanh, có uid/permalink sạch, phân trang thật).
  let graphqlSkip = null;
  if (engine !== "dom") {
    const gql = await harvestGraphql({
      maxPosts,
      keywords,
      requirePhone,
      maxPages: engine === "graphql" ? 3 : 1,
    });
    if (gql && gql.ok) return gql;
    if (engine === "graphql") {
      return {
        ok: false,
        kind: "harvest",
        via: "graphql",
        error: gql?.skipped || "GraphQL không khả dụng",
      };
    }
    graphqlSkip = gql?.skipped || null;
  }
  return domHarvest({ maxPosts, scrollRounds, keywords, requirePhone, graphqlSkip });
}

async function domHarvest({
  maxPosts = 30,
  scrollRounds = 0,
  keywords = [],
  requirePhone = false,
  graphqlSkip = null,
}: any = {}) {
  const collected = new Map();
  let rounds = 0;
  const grab = () => {
    const els = postBlocks();
    for (let i = 0; i < els.length; i++) {
      const key = i; // vị trí trong DOM; sẽ dedupe theo text
      const post = readPostEl(els[i], i);
      if (!post.text && !post.postUrl) continue;
      const dedupe = `${post.postUrl || ""}|${post.text.slice(0, 80)}`;
      if (collected.has(dedupe)) continue;
      collected.set(dedupe, post);
    }
  };

  grab();
  while (scrollRounds > 0 && collected.size < maxPosts && rounds < scrollRounds) {
    rounds += 1;
    window.scrollBy({ top: Math.round(window.innerHeight * 0.85), behavior: "smooth" });
    await sleep(1400 + Math.random() * 900);
    grab();
  }

  let posts = [...collected.values()].slice(0, maxPosts);
  if (keywords?.length) {
    const kws: string[] = keywords.map((k: string) => String(k).toLowerCase().trim()).filter(Boolean);
    posts = posts.filter((p) => kws.some((k) => `${p.text} ${p.author}`.toLowerCase().includes(k)));
  }
  if (requirePhone) posts = posts.filter((p) => p.phones.length > 0);

  const withPhone = posts.filter((p) => p.phones.length > 0).length;
  return {
    ok: true,
    kind: "harvest",
    via: "dom",
    page: detect(),
    scanned: collected.size,
    kept: posts.length,
    withPhone,
    scrollRounds: rounds,
    note: graphqlSkip ? `GraphQL bỏ qua: ${graphqlSkip}` : null,
    posts,
  };
}
