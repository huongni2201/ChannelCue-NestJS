// Điều phối hội đồng: ai được gọi, khi nào dừng, kết quả nào được đổi bản đang xét.
import { withTrace } from "../../infrastructure/ai-trace/index.js";
import { id, nowIso } from "../../infrastructure/util.js";
import { RateLimitError } from "../social/public-api.js";
import { NotSentError } from "./connections.js";
import {
  buildReviewPrompt, MAX_CONTENT, parseFindings, parseRevision, rejectedQuotes, squash, versionOf, type Snapshot,
} from "./prompts.js";
import * as store from "./store.js";
import {
  AI_LABELS, MAX_LIMIT, PLAN_KEYS, ROLES, versionText,
  type Finding, type Response, type ReviewAction, type ReviewAI, type ReviewSession, type ReviewTurn, type Seat, type Step, type TurnKind,
} from "../../../shared/content-review.js";

export type ReviewAsk = (seat: Seat, prompt: string, signal: AbortSignal) => Promise<{ text: string; tokens?: number }>;
export interface ReviewDeps {
  ask: ReviewAsk;
  /** "" = gửi được; khác rỗng là lý do chưa gửi được. */
  ready?: (ai: ReviewAI) => Promise<string>;
  /** Nối sang bài đăng khi chốt nội dung. */
  handoff?: {
    check(session: ReviewSession, content: string): void | Promise<void>;
    create(session: ReviewSession, content: string): Promise<{ id: string }>;
    /** Hủy phiên: trả ý tưởng về lịch tự động. */
    release(session: ReviewSession): void;
  };
  /** Có thì việc chờ AI chạy nền, `applyAction` trả về ngay sau khi đã kiểm tra điều kiện. */
  detach?: (work: Promise<void>) => void;
}

/** Một vòng (hoặc một lần sửa) đang chạy. */
interface Run { sessionId: string; deps: ReviewDeps; signal: AbortSignal; down: Map<ReviewAI, string> }

const MAX_NOTE = 2000;
const MAX_PASTE = 20_000;
const STALE_SESSION = "Phiên đã đổi ở nơi khác, tải lại rồi thử lại";
const REVIEWERS = ["audience", "critic"] as const;
const WEIGHT: Record<Finding["level"], number> = { block: 2, fix: 1, note: 0 };

const rounds = new Set<string>();
const inflight = new Map<string, Set<AbortController>>();

export const isRunning = (sessionId: string) => rounds.has(sessionId) || inflight.has(sessionId);
const abortSession = (sessionId: string) => inflight.get(sessionId)?.forEach((c) => c.abort());
export const abortAll = () => [...inflight.keys()].forEach(abortSession);

async function load(sessionId: string): Promise<Snapshot> {
  const view = await store.readSession(sessionId);
  if (!view) throw new store.ReviewError("Không tìm thấy phiên hội đồng", 404);
  return view;
}

async function abortable(sessionId: string, work: (signal: AbortSignal) => Promise<void>): Promise<void> {
  const controller = new AbortController();
  const set = inflight.get(sessionId) ?? new Set<AbortController>();
  inflight.set(sessionId, set.add(controller));
  try {
    await work(controller.signal);
  } finally {
    set.delete(controller);
    if (!set.size) inflight.delete(sessionId);
  }
}

async function unavailable(view: Snapshot, deps: ReviewDeps): Promise<Map<ReviewAI, string>> {
  const down = new Map<ReviewAI, string>();
  for (const ai of Object.values(view.session.steps[view.session.step].seats)) {
    const problem = await deps.ready?.(ai);
    if (problem) down.set(ai, problem);
  }
  return down;
}

/** Ghi lượt trước khi gửi. `problem`: không gửi được, lượt giữ sẵn lời gửi để chủ kênh dán tay. */
async function begin(view: Snapshot, kind: TurnKind, seat: Seat, prompt: string, problem = ""): Promise<ReviewTurn> {
  const { session } = view;
  const state = session.steps[session.step];
  const turn = await store.startTurn(session.id, session.revision, {
    step: session.step, round: state.round, kind, author: seat.ai, role: seat.role, versionId: state.versionId, prompt, counted: !problem,
  });
  return problem ? (await store.finishTurn(turn.id, { status: "error", error: problem })).turn : turn;
}

/** Gọi AI một lần, không thử lại. `read` ném lỗi thì lượt thành lỗi nhưng chữ gốc vẫn được giữ. */
async function call(
  sessionId: string, turn: ReviewTurn, deps: ReviewDeps, signal: AbortSignal,
  read: (reply: string) => Partial<Pick<ReviewTurn, "findings" | "responses">> = () => ({}),
) {
  const ai = turn.author as ReviewAI;
  let reply = "";
  let tokens = 0;
  try {
    const out = await deps.ask({ role: turn.role!, ai }, turn.prompt, signal);
    reply = out.text;
    tokens = out.tokens ?? 0;
    return await store.finishTurn(turn.id, { status: "done", reply, tokens, ...read(reply) });
  } catch (error) {
    if (error instanceof RateLimitError) {
      await store.amend(sessionId, (s) => {
        s.exhausted = [...new Set([...s.exhausted, ai])];
        s.notice = `Thiếu một bên: ${AI_LABELS[ai]} đã hết hạn mức`;
      });
    }
    return store.finishTurn(turn.id, {
      status: signal.aborted ? "interrupted" : "error", reply, tokens,
      error: (error as Error).message.slice(0, MAX_NOTE), counted: !(error instanceof NotSentError),
    });
  }
}

/** Chủ kênh vừa hỏi trong lúc vòng đang chạy: chế độ tự sửa dừng lại chờ. */
const asked = (view: Snapshot, since: number) =>
  view.turns.slice(since).some((t) => t.author === "owner" && (t.kind === "ask" || t.reply.trim().endsWith("?")));

/** Ý được dùng để sửa bản đang xét: chủ kênh đã đồng ý, hoặc block/fix có câu trích đúng ở vòng này. */
function actionable(view: Snapshot): Finding[] {
  const { session, turns } = view;
  const state = session.steps[session.step];
  const rejected = new Set(rejectedQuotes(view).map(squash));
  const mine = turns.filter((t) => t.step === session.step && t.versionId === state.versionId && (t.status === "done" || t.status === "stale"));
  // Vòng chạy lại không ra kết quả thì ý của vòng trước vẫn còn giá trị.
  const reviewed = Math.max(0, ...mine.filter((t) => t.status === "done" && (t.kind === "review" || t.kind === "check")).map((t) => t.round));
  return mine
    .flatMap((t) => t.findings.filter((f) => session.rulings[f.id] === "accept" || (
      t.status === "done" && t.round === reviewed && session.rulings[f.id] !== "reject"
      && !rejected.has(squash(f.quote)) && f.quoteOk && f.level !== "note")));
}

/** Ý sẽ sửa. Sửa và kiểm lại đi thành cặp, không đủ 2 lượt thì không bắt đầu. */
function revisable(view: Snapshot, down: Map<ReviewAI, string>): Finding[] {
  const findings = actionable(view);
  if (!findings.length) throw new store.ReviewError("Không có ý nào cần sửa");
  const maker = view.session.steps[view.session.step].seats.maker;
  const left = view.session.limit - view.turns.filter((t) => t.counted).length;
  if (!down.has(maker) && left < 2) throw new store.ReviewError("Không đủ lượt cho cả sửa lẫn kiểm lại. Tăng giới hạn nếu muốn sửa.");
  return findings;
}

/** Bên nêu ý nặng nhất kiểm lại, ngang nhau thì Claude. Không bao giờ là Người làm. */
function checker(view: Snapshot, findings: Finding[], down: Map<ReviewAI, string>): Seat | undefined {
  const { seats } = view.session.steps[view.session.step];
  const ids = new Set(findings.map((f) => f.id));
  const weight = (ai: ReviewAI) => Math.max(-1, ...view.turns.filter((t) => t.author === ai)
    .flatMap((t) => t.findings).filter((f) => ids.has(f.id)).map((f) => WEIGHT[f.level]));
  return REVIEWERS.map((role) => ({ role, ai: seats[role] }))
    .filter(({ ai }) => !down.has(ai) && !view.session.exhausted.includes(ai))
    .sort((a, b) => weight(b.ai) - weight(a.ai) || Number(b.ai === "claude") - Number(a.ai === "claude"))[0];
}

/** `revision`: phiên ngay sau khi thêm bản mới; chủ kênh đổi gì sau đó thì không gửi lượt kiểm. */
async function check(run: Run, revision: number, findings: Finding[], responses: Response[], since: number): Promise<void> {
  const view = await load(run.sessionId);
  if (run.signal.aborted || view.session.revision !== revision || (view.session.mode === "auto" && asked(view, since))) return;
  const seat = checker(view, findings, run.down);
  if (!seat) throw new store.ReviewError("Không còn bên nào để kiểm lại bản mới");
  const { prompt, show } = buildReviewPrompt(view, seat.role, { kind: "check", findings, responses });
  const turn = await begin(view, "check", seat, prompt);
  await call(run.sessionId, turn, run.deps, run.signal, (reply) => ({ findings: parseFindings(reply, view, show) }));
}

/** Người làm trả lời từng ý và viết bản mới, rồi một bên phản biện kiểm lại. Không lặp. */
async function revise(run: Run, view: Snapshot, findings: Finding[], since: number): Promise<void> {
  const { step } = view.session;
  const maker: Seat = { role: "maker", ai: view.session.steps[step].seats.maker };
  const { prompt, show } = buildReviewPrompt(view, "maker", { kind: "revise", findings });
  const turn = await begin(view, "revise", maker, prompt, run.down.get(maker.ai));
  if (turn.status !== "running") return;
  let content = "";
  const done = await call(run.sessionId, turn, run.deps, run.signal, (reply) => {
    const next = parseRevision(reply, view, show);
    content = next.content;
    return { responses: next.responses };
  });
  if (done.turn.status !== "done" || !done.current) return;
  await store.addVersion(run.sessionId, view.session.revision, { step, author: maker.ai, content });
  await check(run, view.session.revision + 1, findings, done.turn.responses, since);
}

/** Bước nội dung chưa có bản: Người làm viết V1. false = không có bản để xét. */
async function write(run: Run, view: Snapshot): Promise<boolean> {
  const maker: Seat = { role: "maker", ai: view.session.steps.content.seats.maker };
  const { prompt, show } = buildReviewPrompt(view, "maker", { kind: "write" });
  const turn = await begin(view, "write", maker, prompt, run.down.get(maker.ai));
  if (turn.status !== "running") return false;
  const done = await call(run.sessionId, turn, run.deps, run.signal, (reply) => {
    if (!reply.trim()) throw new Error("AI trả về rỗng");
    if (reply.length > MAX_CONTENT) throw new Error("Bài AI viết quá dài, không được nhận");
    return {};
  });
  if (done.turn.status !== "done" || !done.current) return false;
  await store.addVersion(run.sessionId, view.session.revision, { step: "content", author: maker.ai, content: show(done.turn.reply.trim()) });
  return true;
}

/** Ghế chưa dùng được trong bước này. Chỉ còn một bên thì là đánh giá một nguồn và không tự sửa. */
function shortage(view: Snapshot, down: Map<ReviewAI, string>) {
  const seats = Object.values(view.session.steps[view.session.step].seats);
  const missing = seats.filter((ai) => down.has(ai) || view.session.exhausted.includes(ai));
  const single = seats.length - missing.length <= 1;
  const note = missing.length ? `${single ? "Đánh giá một nguồn" : "Thiếu một bên"}: ${missing.map((ai) => AI_LABELS[ai]).join(", ")} chưa dùng được` : "";
  return { single, note };
}

async function round(run: Run): Promise<void> {
  await store.amend(run.sessionId, (s) => { s.steps[s.step].round++; });
  let view = await load(run.sessionId);
  const since = view.turns.length;
  if (!view.session.steps[view.session.step].versionId) {
    if (!(await write(run, view)) || run.signal.aborted) return;
    const next = await load(run.sessionId);
    if (next.session.revision !== view.session.revision + 1) return;
    view = next;
  }
  const { seats } = view.session.steps[view.session.step];
  // Hai bên đọc cùng một `view` nên không thấy ý của nhau. Bên đã ghi lượt thì luôn được chờ xong, kể cả khi bên sau hết lượt.
  const calls: Promise<unknown>[] = [];
  try {
    for (const role of REVIEWERS) {
      const { prompt, show } = buildReviewPrompt(view, role, { kind: "review" });
      const turn = await begin(view, "review", { role, ai: seats[role] }, prompt, run.down.get(seats[role]));
      if (turn.status === "running") calls.push(call(run.sessionId, turn, run.deps, run.signal, (reply) => ({ findings: parseFindings(reply, view, show) })));
    }
  } finally {
    await Promise.all(calls);
  }
  const after = await load(run.sessionId);
  const { single, note } = shortage(after, run.down);
  if (note) await store.amend(run.sessionId, (s) => { s.notice = note; });
  if (run.signal.aborted || after.session.revision !== view.session.revision || after.session.mode !== "auto" || single || asked(after, since)) return;
  // Tự sửa chỉ theo ý vừa nêu trong vòng này.
  if (!after.turns.slice(since).some((t) => t.kind === "review" && t.status === "done")) return;
  if (actionable(after).length) await revise(run, after, revisable(after, run.down), since);
}

function assertIdle(sessionId: string) {
  if (rounds.has(sessionId)) throw new store.ReviewError("Hội đồng đang chạy. Chờ xong hoặc bấm Dừng.");
}
function assertRunnable(session: ReviewSession) {
  if (session.status !== "open" || session.steps[session.step].status === "locked") throw new store.ReviewError("Bước này đã chốt, mở lại trước khi chạy");
}

/** Một phiên chỉ một vòng chạy. Hết lượt hoặc phiên đổi giữa chừng thì ghi vào phiên, không ném ra ngoài. */
async function exclusive(sessionId: string, revision: number, deps: ReviewDeps, work: (run: Run) => Promise<void>): Promise<void> {
  assertIdle(sessionId);
  rounds.add(sessionId);
  try {
    await abortable(sessionId, async (signal) => {
      // Chủ kênh tự bấm chạy: thử lại cả AI đã báo hết hạn mức.
      await store.amend(sessionId, (s) => { s.exhausted = []; s.notice = ""; });
      const down = await unavailable(await load(sessionId), deps);
      // Chốt, dừng, mở lại hay hủy trong lúc kiểm kết nối: không gửi gì nữa.
      if (signal.aborted) return;
      // Sửa trong lúc đó cũng vậy: lần bấm này không được gửi bản mới đi.
      if ((await load(sessionId)).session.revision !== revision) throw new store.ReviewError(STALE_SESSION);
      await withTrace({ botId: "content-review", source: "content-review", executionType: "review" },
        () => work({ sessionId, deps, signal, down }));
    });
  } catch (error) {
    if (!(error instanceof store.ReviewError)) throw error;
    await store.amend(sessionId, (s) => { s.notice = error.message; });
  } finally {
    rounds.delete(sessionId);
  }
}

export async function runRound(sessionId: string, deps: ReviewDeps): Promise<void> {
  assertIdle(sessionId);
  const { session } = await load(sessionId);
  assertRunnable(session);
  await exclusive(sessionId, session.revision, deps, round);
}

const later = async (deps: ReviewDeps, work: Promise<void>) => { if (deps.detach) deps.detach(work); else await work; };

const text = (value: unknown, max = MAX_NOTE) => {
  const clean = String(value ?? "").trim();
  if (!clean) throw new store.ReviewError("Chưa nhập nội dung", 400);
  if (clean.length > max) throw new store.ReviewError(`Nội dung dài quá ${max} ký tự`, 400);
  return clean;
};

/** Đoạn khóa không còn trong bản chủ kênh chọn thì bỏ khóa, nếu không bản sửa nào cũng bị loại. */
const stillThere = (passages: string[], step: Step, content: string) => {
  const whole = squash(versionText(step, content));
  return passages.filter((passage) => whole.includes(squash(passage)));
};

function ownerTurn(view: Snapshot, revision: number, kind: "say" | "ask", reply: string) {
  const { session } = view;
  const state = session.steps[session.step];
  return store.startTurn(session.id, revision, {
    step: session.step, round: state.round, kind, author: "owner", role: null, versionId: state.versionId, prompt: "", reply, counted: false,
  });
}

interface Act { sessionId: string; revision: number; view: Snapshot; deps: ReviewDeps }
type Handlers = { [K in ReviewAction["type"]]: (act: Act, action: Extract<ReviewAction, { type: K }>) => Promise<unknown> };

const update = ({ sessionId, revision }: Act, mutate: (s: ReviewSession) => void, bump = true) =>
  store.updateSession(sessionId, revision, mutate, { bump });

function assertUnlocked(s: ReviewSession) {
  if (s.steps[s.step].status === "locked") throw new store.ReviewError("Bước này đã chốt, mở lại trước khi sửa");
}

const handlers: Handlers = {
  run: async ({ sessionId, view, deps }) => {
    assertRunnable(view.session);
    // Gọi thẳng `exclusive`: nó đánh dấu đang chạy ngay, phản hồi HTTP không báo nhầm là đã xong.
    await later(deps, exclusive(sessionId, view.session.revision, deps, round));
  },

  revise: async ({ sessionId, view, deps }) => {
    assertRunnable(view.session);
    const down = await unavailable(view, deps);
    // Kiểm kết nối có thể lâu: phiên đổi trong lúc đó thì bỏ lần bấm này.
    if ((await load(sessionId)).session.revision !== view.session.revision) throw new store.ReviewError(STALE_SESSION);
    revisable(view, down);
    assertIdle(sessionId);
    await later(deps, exclusive(sessionId, view.session.revision, deps, async (run) => {
      const now = await load(sessionId);
      await revise(run, now, revisable(now, run.down), now.turns.length);
    }));
  },

  say: async ({ view, revision }, action) => ownerTurn(view, revision, "say", text(action.text)),

  ask: async ({ sessionId, view, revision, deps }, action) => {
    const question = text(action.text);
    await ownerTurn(view, revision, "ask", question);
    const now = await load(sessionId);
    const { seats } = now.session.steps[now.session.step];
    const role = ROLES.find((r) => seats[r] === action.ai)!;
    const { prompt } = buildReviewPrompt(now, role, { kind: "ask", question });
    const turn = await begin(now, "ask", { role, ai: action.ai }, prompt, await deps.ready?.(action.ai));
    if (turn.status !== "running") return;
    await later(deps, abortable(sessionId, async (signal) => { await call(sessionId, turn, deps, signal); }));
  },

  direct: async (act, action) => {
    const added = action.withdraw ? null : { id: id("dir"), text: text(action.text), at: nowIso() };
    await update(act, (s) => {
      s.directives = added ? [...s.directives, added] : s.directives.filter((d) => d.id !== action.withdraw);
    });
  },

  rule: async (act, action) => {
    if (!act.view.turns.some((t) => t.findings.some((f) => f.id === action.findingId))) throw new store.ReviewError("Không tìm thấy ý kiến", 404);
    await update(act, (s) => {
      const { [action.findingId]: _old, ...rest } = s.rulings;
      s.rulings = action.verdict ? { ...rest, [action.findingId]: action.verdict } : rest;
    });
  },

  protect: async (act, action) => {
    const passage = text(action.text);
    const step = act.view.session.step;
    const current = versionOf(act.view, step);
    await update(act, (s) => {
      assertUnlocked(s);
      const state = s.steps[step];
      if (state.protected.includes(passage)) state.protected = state.protected.filter((p) => p !== passage);
      else if (current && stillThere([passage], step, current.content).length) state.protected = [...state.protected, passage];
      else throw new store.ReviewError("Đoạn này không có trong bản đang xét", 400);
    });
  },

  edit: async ({ sessionId, revision, view }, action) => {
    const step = view.session.step;
    let content: string;
    if (step === "plan") {
      if (!action.plan) throw new store.ReviewError("Thiếu kế hoạch", 400);
      const plan = action.plan;
      content = JSON.stringify(Object.fromEntries(PLAN_KEYS.map((key) => [key, String(plan[key] ?? "").trim()])));
    } else {
      content = text(action.content, MAX_CONTENT);
    }
    await store.addVersion(sessionId, revision, { step, author: "owner", content });
    await store.amend(sessionId, (s) => { s.steps[step].protected = stillThere(s.steps[step].protected, step, content); });
  },

  choose: async (act, action) => {
    const step = act.view.session.step;
    const version = act.view.versions.find((v) => v.id === action.versionId && v.step === step);
    if (!version) throw new store.ReviewError("Không tìm thấy phiên bản", 404);
    await update(act, (s) => {
      assertUnlocked(s);
      s.steps[step].versionId = version.id;
      s.steps[step].protected = stillThere(s.steps[step].protected, step, version.content);
    });
  },

  paste: async ({ sessionId, revision, view }, action) => {
    const step = view.session.step;
    const state = view.session.steps[step];
    const turn = view.turns.find((t) => t.id === action.turnId);
    if (!turn || turn.author === "owner" || !["error", "interrupted", "stale"].includes(turn.status)
      || turn.step !== step || turn.versionId !== state.versionId || state.status === "locked") {
      throw new store.ReviewError("Lượt này không dán câu trả lời được nữa");
    }
    const reply = text(action.text, MAX_PASTE);
    // Dựng lại bảng số của lời gửi: chỉ những gì đã có lúc ghi lượt.
    const directives = view.session.directives.filter((d) => d.at <= turn.createdAt);
    const sent = { ...view, turns: view.turns.slice(0, view.turns.indexOf(turn)), session: { ...view.session, directives } };
    const { show } = buildReviewPrompt(sent, turn.role!, { kind: "review" });
    let content = "";
    let patch: Partial<Pick<ReviewTurn, "findings" | "responses">> = {};
    try {
      if (turn.kind === "review" || turn.kind === "check") patch = { findings: parseFindings(reply, view, show) };
      if (turn.kind === "revise") {
        const next = parseRevision(reply, view, show);
        content = next.content;
        patch = { responses: next.responses };
      }
      if (turn.kind === "write") content = text(show(reply), MAX_CONTENT);
    } catch (error) {
      throw new store.ReviewError((error as Error).message, 400);
    }
    await store.finishTurn(turn.id, { ...patch, status: "done", reply, error: "" }, revision);
    if (content) await store.addVersion(sessionId, revision, { step, author: turn.author, content });
  },

  // Giao diện gửi kèm bước đang bấm: chốt nội dung khi chưa chốt kế hoạch bị từ chối.
  lock: async ({ sessionId, revision, view, deps }, action) => {
    const step = action.step ?? view.session.step;
    if (step === "content") await deps.handoff?.check(view.session, versionOf(view, "content")?.content ?? "");
    const session = await store.lockStep(sessionId, revision, step);
    abortSession(sessionId);
    if (step === "content" && deps.handoff) {
      const post = await deps.handoff.create(session, versionOf(view, "content")!.content);
      await store.amend(sessionId, (s) => { s.postId = post.id; });
    }
  },

  reopen: async ({ sessionId, revision }, action) => {
    await store.reopenStep(sessionId, revision, action.step);
    abortSession(sessionId);
  },

  mode: async (act, action) => update(act, (s) => { s.mode = action.mode; }, false),

  limit: async (act, action) => {
    if (!Number.isInteger(action.limit) || action.limit < 1 || action.limit > MAX_LIMIT) {
      throw new store.ReviewError(`Giới hạn lượt từ 1 đến ${MAX_LIMIT}`, 400);
    }
    await update(act, (s) => { s.limit = action.limit; }, false);
  },

  /** Đổi vai là hai AI hoán chỗ; bước đó chạy lại từ đầu, lượt đã dùng không hoàn lại. */
  seats: async (act, action) => {
    const first = act.view.versions.find((v) => v.step === "plan")!;
    await update(act, (s) => {
      assertUnlocked(s);
      const state = s.steps[s.step];
      const other = ROLES.find((r) => state.seats[r] === action.ai)!;
      if (other === action.role) return;
      state.seats = { ...state.seats, [other]: state.seats[action.role], [action.role]: action.ai };
      state.round++;
      state.versionId = s.step === "plan" ? first.id : null;
      state.protected = s.step === "plan" ? stillThere(state.protected, "plan", first.content) : [];
    });
  },

  // Dừng không kiểm `revision`: bấm được cả khi vòng đang chạy vừa đổi phiên.
  stop: async ({ sessionId }) => {
    await store.amend(sessionId, (s) => { s.revision++; s.notice = "Đã dừng"; });
    abortSession(sessionId);
  },

  cancel: async (act) => {
    await update(act, (s) => {
      if (s.status === "done") throw new store.ReviewError("Phiên đã chốt xong, không hủy được");
      s.status = "cancelled";
    });
    abortSession(act.sessionId);
    act.deps.handoff?.release(act.view.session);
  },
};

/** Một thao tác của chủ kênh. `revision`: bản phiên mà chủ kênh đang xem. */
export async function applyAction(sessionId: string, revision: number, action: ReviewAction, deps: ReviewDeps): Promise<void> {
  const view = await load(sessionId);
  if (view.session.status === "cancelled") throw new store.ReviewError("Phiên đã hủy");
  if (action.type !== "stop" && view.session.revision !== revision) throw new store.ReviewError(STALE_SESSION);
  const handle = handlers[action.type] as (act: Act, action: ReviewAction) => Promise<unknown>;
  await handle({ sessionId, revision, view, deps }, action);
}
