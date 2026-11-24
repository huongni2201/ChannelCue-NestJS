import { route, readJson } from "../router.js";
import * as lab from "../../ai/lab.js";

// Routes /api: lab. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
route("GET", /^\/api\/business$/, async () => lab.getBusiness());
route("PATCH", /^\/api\/business$/, async (req) => lab.saveBusiness(await readJson(req)));
route("GET", /^\/api\/lab\/status$/, async () => lab.status());
route("GET", /^\/api\/research$/, async () => lab.listResearch());
route("POST", /^\/api\/research$/, async (req) => lab.startResearch(await readJson(req)));
route("DELETE", /^\/api\/research\/([\w-]+)$/, async (_r, [x]) => lab.deleteResearch(x));
route("GET", /^\/api\/lab\/videos$/, async () => lab.listVideos());
route("POST", /^\/api\/lab\/videos$/, async (req) => lab.addVideo(await readJson(req)));
route("DELETE", /^\/api\/lab\/videos\/([\w-]+)$/, async (_r, [x]) => lab.deleteVideo(x));
route("POST", /^\/api\/lab\/videos\/([\w-]+)\/remake$/, async (req, [x]) => lab.remakeScript(x, await readJson(req)));
route("POST", /^\/api\/lab\/videos\/([\w-]+)\/render$/, async (req, [x]) => lab.renderRemake(x, await readJson(req)));
