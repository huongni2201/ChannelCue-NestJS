// Lưu phiên hội đồng. Mọi lần đổi quyết định đều nằm trong một giao dịch và kiểm `revision` đang xem.
import { type Client, query, tx } from "../../infrastructure/db.js";
import { id, nowIso } from "../../infrastructure/util.js";
import {
  DEFAULT_LIMIT, DEFAULT_SEATS, missingPlanFields, PLAN_LABELS,
  type PlanFields, type ReviewSession, type ReviewTurn, type ReviewVersion, type Step, type StepState,
} from "../../../shared/content-review.js";

export class ReviewError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 = 409) { super(message); }
}

type Row = Record<string, any>;
const local: Client = { query };

const toSession = (r: Row): ReviewSession => ({
  ...JSON.parse(r.data), id: r.id, source: { kind: r.source_kind, ref: r.source_ref },
  status: r.status, revision: r.revision, createdAt: r.created_at, updatedAt: r.updated_at,
});
const toVersion = (r: Row): ReviewVersion => ({ id: r.id, step: r.step, n: r.n, author: r.author, content: r.content, createdAt: r.created_at });
const toTurn = (r: Row): ReviewTurn => ({
  id: r.id, step: r.step, round: r.round, kind: r.kind, author: r.author, role: r.role, versionId: r.version_id,
  revision: r.revision, status: r.status, counted: r.counted === 1, prompt: r.prompt, reply: r.reply,
  findings: JSON.parse(r.findings), responses: JSON.parse(r.responses), error: r.error, tokens: r.tokens, createdAt: r.created_at,
});

async function load(c: Client, sessionId: string): Promise<ReviewSession> {
  const row = (await c.query("SELECT * FROM review_sessions WHERE id = $1", [sessionId])).rows[0];
  if (!row) throw new ReviewError("Không tìm thấy phiên hội đồng", 404);
  return toSession(row);
}

async function save(c: Client, session: ReviewSession) {
  const { id: sessionId, source: _source, status, revision, createdAt: _created, updatedAt: _updated, ...data } = session;
  await c.query("UPDATE review_sessions SET status = $2, revision = $3, data = $4, updated_at = $5 WHERE id = $1",
    [sessionId, status, revision, JSON.stringify(data), nowIso()]);
}

/** Đọc, kiểm `revision`, sửa rồi ghi. `bump`: thao tác làm đổi quyết định hoặc bản đang xét. */
function change<T>(sessionId: string, revision: number, bump: boolean, work: (s: ReviewSession, c: Client) => T | Promise<T>) {
  return tx(async (c) => {
    const session = await load(c, sessionId);
    if (session.revision !== revision) throw new ReviewError("Phiên đã đổi ở nơi khác, tải lại rồi thử lại");
    const value = await work(session, c);
    if (bump) session.revision++;
    await save(c, session);
    return { session, value };
  });
}

async function insertVersion(c: Client, session: ReviewSession, input: Pick<ReviewVersion, "step" | "author" | "content">, select = true) {
  const n = (await c.query("SELECT COALESCE(MAX(n), 0) + 1 AS n FROM review_versions WHERE session_id = $1 AND step = $2", [session.id, input.step])).rows[0].n;
  const version: ReviewVersion = { id: id("rev"), ...input, n, createdAt: nowIso() };
  await c.query("INSERT INTO review_versions(id, session_id, step, n, author, content, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [version.id, session.id, version.step, n, version.author, version.content, version.createdAt]);
  if (select) session.steps[input.step].versionId = version.id;
  return version;
}

export function createSession(input: {
  source: ReviewSession["source"]; snapshot: ReviewSession["snapshot"]; plan: PlanFields; mode?: ReviewSession["mode"]; limit?: number;
}): Promise<ReviewSession> {
  return tx(async (c) => {
    const taken = await c.query("SELECT 1 FROM review_sessions WHERE source_kind = $1 AND source_ref = $2 AND status <> 'cancelled'", [input.source.kind, input.source.ref]);
    if (taken.rows.length) throw new ReviewError("Ý tưởng này đã có phiên hội đồng");
    const stepState = (): StepState => ({ status: "open", versionId: null, seats: { ...DEFAULT_SEATS }, round: 0, protected: [] });
    const session: ReviewSession = {
      id: id("review"), source: input.source, snapshot: input.snapshot, status: "open", mode: input.mode ?? "ask",
      limit: input.limit ?? DEFAULT_LIMIT, step: "plan", steps: { plan: stepState(), content: stepState() },
      directives: [], rulings: {}, exhausted: [], notice: "", postId: "", revision: 1, createdAt: nowIso(), updatedAt: nowIso(),
    };
    await c.query("INSERT INTO review_sessions(id, source_kind, source_ref, status, revision, data, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,'{}',$6,$6)",
      [session.id, input.source.kind, input.source.ref, session.status, session.revision, session.createdAt]);
    await insertVersion(c, session, { step: "plan", author: "owner", content: JSON.stringify(input.plan) });
    await save(c, session);
    return session;
  });
}

export async function readSession(sessionId: string): Promise<{ session: ReviewSession; versions: ReviewVersion[]; turns: ReviewTurn[] } | null> {
  return tx(async (c) => {
    const row = (await c.query("SELECT * FROM review_sessions WHERE id = $1", [sessionId])).rows[0];
    if (!row) return null;
    const versions = (await c.query("SELECT * FROM review_versions WHERE session_id = $1 ORDER BY rowid", [sessionId])).rows.map(toVersion);
    const turns = (await c.query("SELECT * FROM review_turns WHERE session_id = $1 ORDER BY rowid", [sessionId])).rows.map(toTurn);
    return { session: toSession(row), versions, turns };
  });
}

/** Phiên chưa hủy của một ý tưởng, "" nếu chưa có. */
export async function sessionIdFor(ref: string): Promise<string> {
  const row = (await local.query("SELECT id FROM review_sessions WHERE source_kind = 'idea' AND source_ref = $1 AND status <> 'cancelled'", [ref])).rows[0];
  return row?.id ?? "";
}

export async function addVersion(sessionId: string, revision: number, input: Pick<ReviewVersion, "step" | "author" | "content">, { select = true } = {}): Promise<ReviewVersion> {
  return (await change(sessionId, revision, true, (s, c) => {
    if (s.steps[input.step].status === "locked") throw new ReviewError("Bước này đã chốt, mở lại trước khi sửa");
    return insertVersion(c, s, input, select);
  })).value;
}

/** Ghi một quyết định không tạo phiên bản (chỉ đạo, phán quyết, vai, chế độ…). */
export async function updateSession(sessionId: string, revision: number, mutate: (s: ReviewSession) => void, { bump }: { bump: boolean }): Promise<ReviewSession> {
  return (await change(sessionId, revision, bump, mutate)).session;
}

/** Ghi chú của chính ứng dụng (số vòng, cảnh báo, hết hạn mức): không phải quyết định nên không kiểm `revision`. */
export function amend(sessionId: string, mutate: (s: ReviewSession) => void): Promise<ReviewSession> {
  return tx(async (c) => {
    const session = await load(c, sessionId);
    mutate(session);
    await save(c, session);
    return session;
  });
}

export async function startTurn(sessionId: string, revision: number, input: Pick<ReviewTurn, "step" | "round" | "kind" | "author" | "role" | "versionId" | "prompt" | "counted"> & { reply?: string }): Promise<ReviewTurn> {
  return (await change(sessionId, revision, false, async (s, c) => {
    if (s.status === "cancelled") throw new ReviewError("Phiên đã hủy");
    if (input.counted) {
      const used = (await c.query("SELECT COUNT(*) AS n FROM review_turns WHERE session_id = $1 AND counted = 1", [sessionId])).rows[0].n;
      if (used >= s.limit) throw new ReviewError(`Đã dùng hết ${s.limit} lượt của phiên. Tăng giới hạn nếu muốn chạy tiếp.`);
    }
    const done = input.author === "owner";
    const turn: ReviewTurn = {
      ...input, id: id("turn"), revision, status: done ? "done" : "running", reply: input.reply ?? "",
      findings: [], responses: [], error: "", tokens: 0, createdAt: nowIso(),
    };
    await c.query(`INSERT INTO review_turns(id, session_id, step, round, kind, author, role, version_id, revision, status, counted, prompt, reply, created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [turn.id, sessionId, turn.step, turn.round, turn.kind, turn.author, turn.role, turn.versionId, revision, turn.status, turn.counted, turn.prompt, turn.reply, turn.createdAt]);
    return turn;
  })).value;
}

/**
 * Lưu kết quả một lượt. `current` = false: phiên đã đổi trong lúc chờ, kết quả chỉ còn để tham khảo.
 * `revision` (chỉ khi dán tay): chủ kênh đang xem bản nào thì câu trả lời áp vào bản đó.
 */
export function finishTurn(turnId: string, patch: Partial<Pick<ReviewTurn, "status" | "reply" | "findings" | "responses" | "error" | "tokens" | "counted">>, revision?: number): Promise<{ turn: ReviewTurn; current: boolean }> {
  return tx(async (c) => {
    const row = (await c.query("SELECT * FROM review_turns WHERE id = $1", [turnId])).rows[0];
    if (!row) throw new ReviewError("Không tìm thấy lượt", 404);
    const session = await load(c, row.session_id);
    if (revision !== undefined && session.revision !== revision) throw new ReviewError("Phiên đã đổi ở nơi khác, tải lại rồi thử lại");
    const turn: ReviewTurn = { ...toTurn(row), ...patch, revision: revision ?? row.revision };
    const current = session.status !== "cancelled" && session.revision === turn.revision;
    if (!current && turn.status === "done") turn.status = "stale";
    await c.query("UPDATE review_turns SET status = $2, reply = $3, findings = $4, error = $5, tokens = $6, counted = $7, revision = $8, responses = $9 WHERE id = $1",
      [turnId, turn.status, turn.reply, JSON.stringify(turn.findings), turn.error, turn.tokens, turn.counted, turn.revision, JSON.stringify(turn.responses)]);
    return { turn, current };
  });
}

export async function lockStep(sessionId: string, revision: number, step: Step): Promise<ReviewSession> {
  return (await change(sessionId, revision, true, async (s, c) => {
    if (s.status === "cancelled") throw new ReviewError("Phiên đã hủy");
    if (step === "content" && s.steps.plan.status !== "locked") throw new ReviewError("Phải chốt kế hoạch trước");
    const state = s.steps[step];
    if (state.status === "locked") throw new ReviewError("Bước này đã chốt");
    if (!state.versionId) throw new ReviewError("Bước này chưa có bản để chốt");
    if (step === "plan") {
      const content = (await c.query("SELECT content FROM review_versions WHERE id = $1", [state.versionId])).rows[0].content;
      const missing = missingPlanFields(JSON.parse(content) as PlanFields);
      if (missing.length) throw new ReviewError(`Kế hoạch còn thiếu: ${missing.map((k) => PLAN_LABELS[k as keyof PlanFields]).join(", ")}`);
      s.step = "content";
      // Vai ở bước sau mặc định theo bước vừa chốt.
      if (!s.steps.content.versionId) s.steps.content.seats = { ...state.seats };
    } else {
      s.status = "done";
    }
    state.status = "locked";
    s.notice = "";
  })).session;
}

export async function reopenStep(sessionId: string, revision: number, step: Step): Promise<ReviewSession> {
  return (await change(sessionId, revision, true, (s) => {
    if (s.status === "cancelled") throw new ReviewError("Phiên đã hủy");
    s.status = "open";
    s.step = step;
    s.steps[step].status = "open";
    if (step === "plan" && s.steps.content.versionId) s.steps.content.status = "stale";
  })).session;
}

/** Khởi động lại: lượt đang chạy không còn tiến trình nào chờ kết quả. */
export async function interruptRunning(): Promise<void> {
  await local.query("UPDATE review_turns SET status = 'interrupted', error = 'Ứng dụng đã khởi động lại giữa lượt' WHERE status = 'running'");
}
