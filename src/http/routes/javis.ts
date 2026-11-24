import { route, readJson } from "../router.js";
import * as javis from "../../ai/javis.js";

// Routes /api: javis. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
route("GET", /^\/api\/brain$/, async () => javis.brain());
route("POST", /^\/api\/brain\/notes$/, async (req) => javis.saveNote(await readJson(req)));
route("DELETE", /^\/api\/brain\/notes\/([\w-]+)$/, async (_r, [x]) => javis.deleteNote(x));
route("POST", /^\/api\/brain\/skills$/, async (req) => javis.saveSkill(await readJson(req)));
route("DELETE", /^\/api\/brain\/skills\/([\w-]+)$/, async (_r, [x]) => javis.deleteSkill(x));
route("PATCH", /^\/api\/brain\/chatbot$/, async (req) => javis.saveChatbot(await readJson(req)));
route("POST", /^\/api\/write$/, async (req) => javis.write(await readJson(req)));
route("POST", /^\/api\/chatbot\/test$/, async (req) => javis.chatTest(await readJson(req)));
route("GET", /^\/api\/remarketing\/audience$/, async (req) => { const q = new URL(req.url, "http://x").searchParams; return javis.audience({ days: q.get("days") || 0, platform: q.get("platform") || "" }); });
route("POST", /^\/api\/remarketing\/preview$/, async (req) => javis.preview(await readJson(req)));
route("GET", /^\/api\/remarketing\/runs$/, async () => javis.runs());
route("POST", /^\/api\/remarketing\/runs$/, async (req) => javis.startRun(await readJson(req)));
route("POST", /^\/api\/remarketing\/runs\/([\w-]+)\/stop$/, async (_r, [x]) => javis.stopRun(x));
