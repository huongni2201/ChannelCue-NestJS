import { route, readJson } from "../router.js";
import * as ideas from "../../social/ideas.js";
import { categoryResults } from "../../social/idea-learning.js";
import * as generator from "../../social/idea-generator.js";
import * as pagePlan from "../../social/page-plan.js";

route("POST", /^\/api\/ideas\/generate$/, async () => generator.generateIdeas());
route("GET", /^\/api\/ideas\/settings$/, async () => generator.ideaSettings());
route("PATCH", /^\/api\/ideas\/settings$/, async (req) => generator.saveIdeaSettings(await readJson(req)));

route("GET", /^\/api\/page-plan$/, async () => ({ ...pagePlan.pagePlan(), coveredUntil: pagePlan.coveredUntil() }));
route("PATCH", /^\/api\/page-plan$/, async (req) => pagePlan.savePagePlan(await readJson(req)));
route("POST", /^\/api\/page-plan\/fill$/, async () => pagePlan.fillCalendar());

route("GET", /^\/api\/ideas\/results$/, async () => categoryResults(Date.now() - 30 * 86_400_000));
route("GET", /^\/api\/ideas$/, async (_r, _p, url) =>
  ideas.listIdeas((url.searchParams.get("status") || undefined) as ideas.Idea["status"] | undefined));
route("PATCH", /^\/api\/ideas\/([\w-]+)$/, async (req, [x]) => {
  const { status, title, angle, contentType, channels } = await readJson(req);
  return ideas.updateIdea(x, { status, title, angle, contentType, channels });
});
