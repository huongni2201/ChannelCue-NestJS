import { allPhones } from "../../shared/lead-text.ts";
import * as parse from "../fb-parse.ts";
import { detect } from "./detect.ts";
import { blockText, findAuthor, findPermalink, norm, sleep } from "./dom.ts";
import { COMMENT_OPS, patchVars, pickOp, relay } from "./relay.ts";

/** Bấm "Xem thêm bình luận"/"Xem các bình luận trước" vài lần để lộ thêm. */
async function expandComments(rounds = 3) {
  const labels = [
    "Xem thêm bình luận",
    "Xem các bình luận trước",
    "Xem thêm câu trả lời",
    "Xem các câu trả lời",
    "View more comments",
    "View previous comments",
    "See more replies",
  ];
  let clicks = 0;
  for (let r = 0; r < rounds; r++) {
    let clicked = 0;
    const nodes = document.querySelectorAll<HTMLElement>('div[role="button"], span[role="button"], a[role="link"]');
    for (const el of nodes) {
      const t = norm(el.innerText || el.textContent);
      if (!t || t.length > 60) continue;
      if (!labels.some((l) => t.toLowerCase().startsWith(l.toLowerCase()))) continue;
      try {
        el.click();
        clicked += 1;
        clicks += 1;
      } catch { /* bỏ qua */ }
      if (clicked >= 6) break;
    }
    if (!clicked) break;
    await sleep(1200);
  }
  return clicks;
}

/**
 * Lấy bình luận bằng GraphQL. Không tìm được thì trả `{skipped}` để rơi về DOM.
 * Hai nguồn: (1) gọi operation bình luận đã học, (2) đọc lại response mà
 * net-hook đã bắt được từ request người dùng vừa bấm "Xem thêm bình luận".
 */
async function commentsGraphql({ maxComments = 60 }: any = {}) {
  const page = detect();
  if (page.platform !== "facebook") return null;

  let ops;
  try {
    ops = await relay("OPS", {}, 4000);
  } catch (err) {
    return { skipped: `không liên lạc được net-hook (${(err instanceof Error ? err.message : String(err))})` };
  }
  if (!Array.isArray(ops) || ops.length === 0) {
    return { skipped: "chưa học được operation nào — mở bình luận của bài rồi quét lại" };
  }

  const collected: ReturnType<typeof parse.extractComments> = [];
  const push = (list: typeof collected) => {
    for (const c of list) {
      const k = `${c.author}|${c.text.slice(0, 100)}`;
      if (collected.some((x) => `${x.author}|${x.text.slice(0, 100)}` === k)) continue;
      collected.push(c);
    }
  };

  const op = pickOp(ops, COMMENT_OPS);
  let called = false;
  if (op) {
    const { vars } = patchVars(op.variables, { count: maxComments });
    try {
      const r = await relay(
        "CALL",
        { friendlyName: op.friendlyName, docId: op.docId, variables: vars },
        30000,
      );
      if (r?.ok) {
        called = true;
        push(parse.extractComments(r.data));
      }
    } catch {
      /* thử nguồn 2 */
    }
  }

  // Nguồn 2: response đã bắt sẵn (không gọi thêm gì lên Facebook).
  const recent = ops
    .filter((o) => o !== op && o.friendlyName)
    .sort((a, b) => (b.at || 0) - (a.at || 0))
    .slice(0, 4);
  for (const o of recent) {
    if (collected.length >= maxComments) break;
    try {
      const r = await relay("LAST_RESPONSE", { friendlyName: o.friendlyName }, 4000);
      if (r?.data) push(parse.extractComments(r.data));
    } catch {
      /* bỏ qua */
    }
  }

  if (!collected.length) {
    return {
      skipped: op
        ? `đã gọi ${op.friendlyName} nhưng không bóc được bình luận nào`
        : "chưa học được operation bình luận nào",
    };
  }

  const list = collected.slice(0, maxComments);
  const flatPhones = [...new Set(list.flatMap((c) => c.phones))];
  return {
    ok: true,
    kind: "comments",
    via: "graphql",
    op: op?.friendlyName || null,
    called,
    page,
    postUrl: location.href.split("?")[0],
    postText: "",
    postPhones: [],
    expandClicks: 0,
    count: list.length,
    commentPhones: flatPhones,
    comments: list,
  };
}

/** Lấy bình luận của bài đang mở. */
export async function comments({ maxComments = 60, expand = 2, engine = "auto" }: any = {}) {
  let gqlSkip = null;
  if (engine !== "dom") {
    const gql = await commentsGraphql({ maxComments });
    if (gql && gql.ok) return gql;
    if (engine === "graphql") {
      return {
        ok: false,
        kind: "comments",
        via: "graphql",
        error: gql?.skipped || "GraphQL không khả dụng",
      };
    }
    gqlSkip = gql?.skipped || null;
  }
  return domComments({ maxComments, expand, gqlSkip });
}

async function domComments({ maxComments = 60, expand = 2, gqlSkip = null }: any = {}) {
  let expandClicks = 0;
  if (expand > 0) expandClicks = await expandComments(expand);

  // Bài đang mở: article lớn nhất trên trang.
  const arts = [...document.querySelectorAll<HTMLElement>('[role="article"]')];
  let main = arts[0] || document;
  if (arts.length > 1) {
    main = arts.reduce((a, b) => ((b.innerText || "").length > (a.innerText || "").length ? b : a));
  }

  const nested = [...main.querySelectorAll('[role="article"]')].filter((a) => a !== main);
  const list = [];
  const seen = new Set();
  for (const el of nested) {
    const text = blockText(el, { max: 1500 });
    if (!text || text.length < 2) continue;
    const key = text.slice(0, 100);
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({
      author: findAuthor(el),
      text,
      phones: allPhones(text),
    });
    if (list.length >= maxComments) break;
  }

  // Nếu DOM không tách được, dùng cả text bài + mọi dir=auto để bắt SĐT.
  const postText = blockText(main, { max: 3000 });
  const flatPhones = allPhones(list.map((c) => c.text).join("\n"));

  return {
    ok: true,
    kind: "comments",
    via: "dom",
    page: detect(),
    postUrl: findPermalink(main) || location.href.split("?")[0],
    postText,
    postPhones: allPhones(postText),
    expandClicks,
    count: list.length,
    commentPhones: flatPhones,
    note: gqlSkip ? `GraphQL bỏ qua: ${gqlSkip}` : null,
    comments: list,
  };
}
