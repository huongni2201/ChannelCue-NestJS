// API /api/content-review. Chỉ phục vụ trên máy này. Kiểu trả về theo shared/content-review.ts.
import type { IncomingMessage } from "node:http";
import { Controller, Get, HttpException, Param, Post, Put, Req, UseFilters, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { createLogger, errorMeta } from "../../infrastructure/logger.js";
import { ErrorBodyFilter, LocalOnlyGuard, parse, readJsonBody } from "../../infrastructure/local-api.js";
import { listIdeas } from "../social/public-api.js";
import { confirmations, setConfirmations } from "./connections.js";
import { applyAction, isRunning, type ReviewDeps } from "./engine.js";
import { connectionStatus, liveAsk, readyProblem } from "./live.js";
import { openIdeaSession, postHandoff } from "./post-handoff.js";
import { readSession, ReviewError } from "./store.js";
import { MAX_LIMIT, REVIEW_AIS, ROLES, type ReviewAction, type ReviewView } from "../../../shared/content-review.js";

const log = createLogger("content-review");
/** Đủ cho một bản dán tay 20.000 ký tự tiếng Việt. */
const BODY_LIMIT = 128_000;

const short = z.string().max(2000);
const note = z.string().trim().min(1).max(2000);
const ref = z.string().min(1).max(60);
const ai = z.enum(REVIEW_AIS);
const step = z.enum(["plan", "content"]);
const mode = z.enum(["ask", "auto"]);
const limit = z.number().int().min(1).max(MAX_LIMIT);
const plan = z.object({ title: short, angle: short, audience: short, goal: short, measure: short, message: short, materials: short, keep: short });
const plain = <T extends string>(type: T) => z.object({ type: z.literal(type) });

const actionSchema = z.discriminatedUnion("type", [
  plain("run"), plain("revise"), plain("stop"), plain("cancel"),
  z.object({ type: z.literal("say"), text: note }),
  z.object({ type: z.literal("ask"), ai, also: z.array(ai).max(2).optional(), text: note }),
  z.object({ type: z.literal("direct"), text: note.optional(), withdraw: ref.optional() }),
  z.object({ type: z.literal("rule"), findingId: ref, verdict: z.enum(["accept", "reject"]).nullable() }),
  z.object({ type: z.literal("protect"), text: note }),
  z.object({ type: z.literal("edit"), content: z.string().max(10_000).optional(), plan: plan.optional() }),
  z.object({ type: z.literal("paste"), turnId: ref, text: z.string().trim().min(1).max(20_000) }),
  z.object({ type: z.literal("choose"), versionId: ref }),
  z.object({ type: z.literal("lock"), step: step.optional() }),
  z.object({ type: z.literal("reopen"), step }),
  z.object({ type: z.literal("mode"), mode }),
  z.object({ type: z.literal("seats"), role: z.enum(ROLES), ai }),
  z.object({ type: z.literal("limit"), limit }),
]) satisfies z.ZodType<ReviewAction>;

const revisionSchema = z.object({ revision: z.number().int() });
const openSchema = z.object({ ideaId: ref, plan, mode: mode.optional(), limit: limit.optional() });
const confirmSchema = z.object({ codexNoCredit: z.boolean(), claudeNoUsageCredits: z.boolean(), agyNoCredits: z.boolean() }).partial();

const deps: ReviewDeps = {
  ask: liveAsk,
  ready: readyProblem,
  handoff: postHandoff(),
  detach: (work) => { void work.catch((error) => log.error("Vòng hội đồng lỗi", errorMeta(error))); },
};

async function http<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ReviewError) throw new HttpException(error.message, error.status);
    throw error;
  }
}

async function view(sessionId: string): Promise<ReviewView> {
  const data = await readSession(sessionId);
  if (!data) throw new ReviewError("Không tìm thấy phiên hội đồng", 404);
  const { snapshot, source } = data.session;
  const idea = listIdeas().find((i) => i.id === source.ref);
  return {
    ...data,
    used: data.turns.filter((t) => t.counted).length,
    running: isRunning(sessionId),
    ideaChanged: !!idea && (idea.title !== snapshot.title || idea.angle !== snapshot.angle),
  };
}

const connections = async () => ({ confirmations: confirmations(), ais: await connectionStatus() });

@Controller("api/content-review")
@UseGuards(LocalOnlyGuard)
@UseFilters(ErrorBodyFilter)
export class ContentReviewController {
  @Get("connections")
  connections() {
    return connections();
  }

  @Put("connections")
  async confirm(@Req() request: IncomingMessage) {
    setConfirmations(parse(confirmSchema, await readJsonBody(request, BODY_LIMIT)));
    return connections();
  }

  @Post("sessions")
  async open(@Req() request: IncomingMessage) {
    const input = parse(openSchema, await readJsonBody(request, BODY_LIMIT));
    return http(async () => view((await openIdeaSession(input)).id));
  }

  @Get("sessions/:id")
  read(@Param("id") sessionId: string) {
    return http(() => view(sessionId));
  }

  @Post("sessions/:id/actions")
  async act(@Param("id") sessionId: string, @Req() request: IncomingMessage) {
    const body = await readJsonBody(request, BODY_LIMIT);
    const { revision } = parse(revisionSchema, body);
    const action = parse(actionSchema, body);
    return http(async () => {
      await applyAction(sessionId, revision, action, deps);
      return view(sessionId);
    });
  }
}
