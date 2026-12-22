import { route, readJson } from "../router.js";
import * as ideas from "../../social/ideas.js";

route("GET", /^\/api\/ideas$/, async (_r, _p, url) =>
  ideas.listIdeas((url.searchParams.get("status") || undefined) as ideas.Idea["status"] | undefined));
route("PATCH", /^\/api\/ideas\/([\w-]+)$/, async (req, [x]) => {
  const { status, title, angle } = await readJson(req);
  return ideas.updateIdea(x, { status, title, angle });
});
