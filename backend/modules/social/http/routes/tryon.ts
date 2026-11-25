import { route, readJson } from "../router.js";
import * as tryon from "../../ai/tryon.js";

// Routes /api: thay đổi trang phục bằng AI web.
route("GET", /^\/api\/tryon$/, async () => ({
  jobs: tryon.list(),
  status: tryon.statusInfo(),
  defaultPrompt: tryon.DEFAULT_TRYON_PROMPT,
}));
route("GET", /^\/api\/tryon\/library$/, async () => tryon.library());
route("POST", /^\/api\/tryon$/, async (req) => tryon.create(await readJson(req)));
route("DELETE", /^\/api\/tryon\/([\w-]+)$/, async (_r, [x]) => tryon.remove(x));
