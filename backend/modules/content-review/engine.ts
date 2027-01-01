// Điều phối hội đồng: ai được gọi, khi nào dừng, kết quả nào được đổi bản đang xét.
import { startActivity } from "../../infrastructure/activity.js";
import { withTrace } from "../../infrastructure/ai-trace/index.js";
import { fieldIdOf, runInField } from "../../infrastructure/fields.js";
import { id, nowIso } from "../../infrastructure/util.js";
import { RateLimitError } from "../social/public-api.js";
import { NotSentError } from "./connections.js";
import {
  buildReviewPrompt, MAX_CONTENT, parseCompare, parseFindings, parseRevision, parseUpgrade, versionOf, type Snapshot, type Task,
} from "./prompts.js";
import * as store from "./store.js";
import {
  AI_LABELS, MAX_FIXES, MAX_LIMIT, PLAN_KEYS, ROLES, versionText,
  type Finding, type Response, type AiTask, type ReviewAction, type ReviewAI, type ReviewSession, type ReviewTurn, type Seat, type Step, type TurnKind,
} from "../../../shared/content-review.js";
import { isReview, raisedAgain, squash } from "../../../shared/review-rulings.js";

export type ReviewAsk = (seat: Seat, prompt: string, signal: AbortSignal, task: AiTask) => Promise<{ text: string; tokens?: number }>;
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
/** Một lượt nâng bản và hai lượt chấm. */
const UPGRADE_TURNS = 3;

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
async function begin(view: Snapshot, kind: TurnKind, seat: Seat, prompt: string, problem = "", versionId = view.session.steps[view.session.step].versionId): Promise<ReviewTurn> {
  const { session } = view;
  const state = session.steps[session.step];
  const turn = await store.startTurn(session.id, session.revision, {
    step: session.step, round: state.round, kind, author: seat.ai, role: seat.role, versionId, prompt, counted: !problem,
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
  const activity = startActivity("content-review", { ref: sessionId, title: `Hội đồng AI, ${AI_LABELS[ai]}`, total: 1 });
  activity.step("Đang chờ trả lời", 1);
  try {
    const task = turn.kind === "upgrade" ? "revise" : turn.kind === "compare" ? "check" : turn.kind as AiTask;
    const out = await deps.ask({ role: turn.role!, ai }, turn.prompt, signal, task);
    reply = out.text;
    tokens = out.tokens ?? 0;
    return await store.finishTurn(turn.id, { status: "done", reply, tokens, ...read(reply) });
  } catch (error) {
    activity.fail((error as Error).message.slice(0, MAX_NOTE));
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
  } finally {
    activity.end();
  }
}

/** Chủ kênh vừa hỏi trong lúc vòng đang chạy: chế độ tự sửa dừng lại chờ. */
const asked = (view: Snapshot, since: number) =>
  view.turns.slice(since).some((t) => t.author === "owner" && (t.kind === "ask" || t.reply.trim().endsWith("?")));

/** Ý được dùng để sửa một bản (mặc định bản đang xét): chủ kênh đã đồng ý, hoặc block/fix có câu trích đúng ở vòng này. */
function actionable(view: Snapshot, versionId = view.session.steps[view.session.step].versionId): Finding[] {
  const { session, turns } = view;
  const mine = turns.filter((t) => t.step === session.step && t.versionId === versionId && (t.status === "done" || t.status === "stale"));
  // Mỗi ghế giữ ý ở lượt đọc được gần nhất của mình: vòng thiếu một bên không xoá ý của bên đó.
  const latest = new Map<ReviewTurn["role"], number>();
  for (const t of mine) if (t.status === "done" && isReview(t)) latest.set(t.role, Math.max(latest.get(t.role) ?? 0, t.round));
  return mine
    .flatMap((t) => t.findings.filter((f) => session.rulings[f.id] === "accept" || (
      t.status === "done" && t.round === latest.get(t.role) && session.rulings[f.id] !== "reject"
      && !raisedAgain(session.rulings, turns, t, f) && f.quoteOk && f.level !== "note")));
}

/** Ý sẽ sửa. Sửa và kiểm lại đi thành cặp, không đủ lượt cho Chuyên viên nội dung và mọi bên kiểm được thì không bắt đầu. */
function revisable(view: Snapshot, down: Map<ReviewAI, string>): Finding[] {
  const findings = actionable(view);
  if (!findings.length) throw new store.ReviewError("Không có ý nào cần sửa");
  const { seats } = view.session.steps[view.session.step];
  const need = 1 + REVIEWERS.filter((role) => !down.has(seats[role]) && !view.session.exhausted.includes(seats[role])).length;
  const left = view.session.limit - view.turns.filter((t) => t.counted).length;
  if (!down.has(seats.maker) && left < need) throw new store.ReviewError("Không đủ lượt cho cả sửa lẫn kiểm lại. Tăng giới hạn nếu muốn sửa.");
  return findings;
}

/** Hai bên góp ý cùng đọc một `view` nên không thấy ý của nhau. Bên đã ghi lượt thì luôn được chờ xong, kể cả khi bên sau hết lượt. */
async function review(run: Run, view: Snapshot, task: Extract<Task, { kind: "review" | "check" }>): Promise<Snapshot> {
  const { seats } = view.session.steps[view.session.step];
  const calls: Promise<unknown>[] = [];
  try {
    for (const role of REVIEWERS) {
      const ai = seats[role];
      const problem = run.down.get(ai) ?? (view.session.exhausted.includes(ai) ? `${AI_LABELS[ai]} đã hết hạn mức` : "");
      const { prompt, show } = buildReviewPrompt(view, role, task);
      const turn = await begin(view, task.kind, { role, ai }, prompt, problem);
      if (turn.status === "running") calls.push(call(run.sessionId, turn, run.deps, run.signal, (reply) => ({ findings: parseFindings(reply, view, show, task.kind) })));
    }
  } finally {
    await Promise.all(calls);
  }
  const after = await load(run.sessionId);
  const { note } = shortage(after, run.down);
  if (note) await store.amend(run.sessionId, (s) => { s.notice = note; });
  return after;
}

/** Chuyên viên nội dung trả lời từng ý và viết bản mới. `null` = không có bản mới. */
async function revise(run: Run, view: Snapshot, findings: Finding[]): Promise<Response[] | null> {
  const { step } = view.session;
  const maker: Seat = { role: "maker", ai: view.session.steps[step].seats.maker };
  const { prompt, show } = buildReviewPrompt(view, "maker", { kind: "revise", findings });
  const turn = await begin(view, "revise", maker, prompt, run.down.get(maker.ai));
  if (turn.status !== "running") return null;
  let content = "";
  const done = await call(run.sessionId, turn, run.deps, run.signal, (reply) => {
    const next = parseRevision(reply, view, show);
    content = next.content;
    return { responses: next.responses };
  });
  if (done.turn.status !== "done" || !done.current) return null;
  await store.addVersion(run.sessionId, view.session.revision, { step, author: maker.ai, content });
  return done.turn.responses;
}

/** Cả hai ghế góp ý đã đọc bản đang xét ở vòng này. Chuyên viên nội dung không tính là nguồn kiểm. */
function bothChecked({ session, turns }: Snapshot) {
  const { round, versionId } = session.steps[session.step];
  return REVIEWERS.every((role) => turns.some((t) => t.step === session.step && t.versionId === versionId && t.round === round
    && t.role === role && t.status === "done" && isReview(t)));
}

/** Được tự sửa tiếp sau lượt góp ý: phiên không đổi, chủ kênh không hỏi, đủ hai bên kiểm. */
const mayFix = (run: Run, before: Snapshot, after: Snapshot, since: number) =>
  !run.signal.aborted && after.session.revision === before.session.revision && after.session.mode === "auto"
  && bothChecked(after) && !asked(after, since);

/** Sửa rồi cả hai bên kiểm lại. Chế độ tự sửa lặp đến khi không còn ý chặn, tối đa `MAX_FIXES` lần; hỏi trước thì mỗi lần bấm một lần sửa. */
async function settle(run: Run, start: Snapshot, first: Finding[], since: number): Promise<void> {
  let view = start;
  let findings = first;
  for (let n = 1; ; n++) {
    const responses = await revise(run, view, findings);
    if (!responses) return;
    const next = await load(run.sessionId);
    // Chủ kênh đổi gì sau khi có bản mới thì không gửi lượt kiểm.
    if (run.signal.aborted || next.session.revision !== view.session.revision + 1 || (next.session.mode === "auto" && asked(next, since))) return;
    view = await review(run, next, { kind: "check", findings, responses });
    if (!mayFix(run, next, view, since) || !actionable(view).length) return;
    if (n === MAX_FIXES) {
      await store.amend(run.sessionId, (s) => { s.notice = `Chưa đồng thuận sau ${MAX_FIXES} lần sửa. Bạn phán từng ý còn lại, hoặc chốt nếu chấp nhận.`; });
      return;
    }
    findings = revisable(view, run.down);
  }
}

/** Hết lỗi thì thử làm bài hay hơn: một bản nâng cấp, hai bên chấm mù, cùng chọn mới thay. Mỗi bản chỉ thử một lần. */
async function upgrade(run: Run, since: number): Promise<void> {
  const view = await load(run.sessionId);
  const { session, turns } = view;
  if (run.signal.aborted || session.step !== "content" || !bothChecked(view) || asked(view, since) || actionable(view).length) return;
  const { seats, round, versionId } = session.steps.content;
  const mine = turns.filter((t) => t.step === "content" && t.versionId === versionId && t.status === "done");
  if (mine.some((t) => t.kind === "upgrade" || t.kind === "compare")) return;
  if (mine.some((t) => t.round === round && t.findings.some((f) => f.level !== "note" && session.rulings[f.id] !== "reject"))) return;
  if (Object.values(seats).some((ai) => run.down.has(ai) || session.exhausted.includes(ai))) return;
  // Ý phải trích được câu có thật trong bài thì mới có chỗ để sửa.
  const ideas = mine.flatMap((t) => t.findings).filter((f) => f.level === "note" && f.quoteOk && session.rulings[f.id] !== "reject");
  if (!ideas.length) return;
  if (session.limit - turns.filter((t) => t.counted).length < UPGRADE_TURNS) {
    await store.amend(run.sessionId, (s) => { s.notice = `Chưa thử nâng bản vì cần ${UPGRADE_TURNS} lượt. Tăng giới hạn rồi chạy lại nếu muốn.`; });
    return;
  }

  const old = versionOf(view, "content")!;
  const maker: Seat = { role: "maker", ai: seats.maker };
  const asking = buildReviewPrompt(view, "maker", { kind: "upgrade", findings: ideas });
  const turn = await begin(view, "upgrade", maker, asking.prompt);
  let content = "";
  const written = await call(run.sessionId, turn, run.deps, run.signal, (reply) => {
    content = parseUpgrade(reply, view, asking.show, ideas);
    return {};
  });
  if (written.turn.status !== "done" || !written.current || squash(content) === squash(old.content)) return;
  const candidate = await store.addVersion(run.sessionId, session.revision, { step: "content", author: maker.ai, content }, { select: false });

  const judged = await load(run.sessionId);
  const calls: Promise<unknown>[] = [];
  try {
    for (const role of REVIEWERS) {
      // Hai người thấy thứ tự ngược nhau: ai quen chọn bản A thì phiếu cũng không tự dồn về một phía.
      const newIs = role === REVIEWERS[0] ? "A" : "B";
      const [a, b] = newIs === "A" ? [content, old.content] : [old.content, content];
      const { prompt, show } = buildReviewPrompt(judged, role, { kind: "compare", a, b });
      const vote = await begin(judged, "compare", { role, ai: seats[role] }, prompt, "", candidate.id);
      calls.push(call(run.sessionId, vote, run.deps, run.signal, (reply) => {
        const { pick, say, findings } = parseCompare(reply, show, content);
        const won = pick === newIs;
        return { responses: [{ id: candidate.id, decision: won ? "accept" : "reject", reason: say }], findings: won ? findings : [] };
      }));
    }
  } finally {
    await Promise.all(calls);
  }
  if (run.signal.aborted) return;
  const votes = (await load(run.sessionId)).turns.filter((t) => t.kind === "compare" && t.versionId === candidate.id);
  const won = votes.length === REVIEWERS.length && votes.every((t) => t.status === "done" && isReview(t) && !t.findings.length);
  if (won) await store.updateSession(run.sessionId, judged.session.revision, (s) => { s.steps.content.versionId = candidate.id; }, { bump: true });
  await store.amend(run.sessionId, (s) => {
    s.notice = won ? `Nâng bản: cả hai bên chọn V${candidate.n}, đã đổi sang bản mới.` : `Nâng bản: V${candidate.n} chưa được cả hai bên chọn, giữ V${old.n}.`;
  });
}

/** Bản do Chuyên viên nội dung sửa theo góp ý thì chỉ kiểm lại các ý đó: soi mới mỗi vòng sẽ luôn ra ý mới và không bao giờ xong. */
function reviewTask(view: Snapshot): Extract<Task, { kind: "review" | "check" }> {
  const { step } = view.session;
  const current = versionOf(view, step)!;
  const source = view.turns.filter((t) => t.step === step && (t.kind === "write" || t.kind === "revise" || t.kind === "upgrade")
    && t.status === "done" && t.createdAt <= current.createdAt).at(-1);
  if (current.author === "owner" || source?.kind !== "revise") return { kind: "review" };
  return { kind: "check", findings: actionable(view, source.versionId), responses: source.responses };
}

/** Bước nội dung chưa có bản: Chuyên viên nội dung viết V1. false = không có bản để xét. */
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
  const after = await review(run, view, reviewTask(view));
  if (mayFix(run, view, after, since) && actionable(after).length) await settle(run, after, revisable(after, run.down), since);
  await upgrade(run, since);
}

/** Hồ sơ, giá, lịch Page trong lời gửi và bài chốt theo lĩnh vực của phiên; việc chạy nền thừa hưởng. */
const inSessionField = <T>(session: ReviewSession, work: () => T): T => runInField(fieldIdOf(session.snapshot), work);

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
  await inSessionField(session, () => exclusive(sessionId, session.revision, deps, round));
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

/** Một AI trả lời tin chủ kênh vừa gửi, tốn 1 lượt. */
async function answer({ sessionId, deps }: Act, ai: ReviewAI, question: string): Promise<void> {
  const now = await load(sessionId);
  const { seats } = now.session.steps[now.session.step];
  const role = ROLES.find((r) => seats[r] === ai)!;
  const { prompt } = buildReviewPrompt(now, role, { kind: "ask", question });
  const turn = await begin(now, "ask", { role, ai }, prompt, await deps.ready?.(ai));
  if (turn.status !== "running") return;
  await later(deps, abortable(sessionId, async (signal) => { await call(sessionId, turn, deps, signal); }));
}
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
      await settle(run, now, revisable(now, run.down), now.turns.length);
      await upgrade(run, now.turns.length);
    }));
  },

  // Tin nhắn cả nhóm luôn được lưu; Chuyên viên nội dung trả lời thay nhóm nếu phiên còn lượt.
  say: async (act, action) => {
    const said = text(action.text);
    await ownerTurn(act.view, act.revision, "say", said);
    const { session, turns } = act.view;
    if (turns.filter((t) => t.counted).length >= session.limit) {
      await store.amend(act.sessionId, (s) => { s.notice = "Tin đã lưu nhưng phiên hết lượt nên chưa ai trả lời. Tăng giới hạn nếu cần."; });
      return;
    }
    await answer(act, session.steps[session.step].seats.maker, said);
  },

  ask: async (act, action) => {
    const question = text(action.text);
    await ownerTurn(act.view, act.revision, "ask", question);
    for (const ai of new Set([action.ai, ...(action.also ?? [])])) await answer(act, ai, question);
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
    if (!turn || turn.author === "owner" || turn.kind === "upgrade" || turn.kind === "compare" || !["error", "interrupted", "stale"].includes(turn.status)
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
      if (turn.kind === "review" || turn.kind === "check") patch = { findings: parseFindings(reply, view, show, turn.kind) };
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
  await inSessionField(view.session, () => handle({ sessionId, revision, view, deps }, action));
}
