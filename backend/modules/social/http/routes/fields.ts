import { route, readJson } from "../router.js";
import { deleteField, listFields, updateField } from "../../../../infrastructure/fields.js";
import { assignPage, createField, knownPages } from "../../social/page-fields.js";

// Routes /api: lĩnh vực. Kiểm tra đầu vào và câu báo lỗi nằm ở infrastructure/fields.ts.
route("GET", /^\/api\/fields$/, async () => ({ fields: listFields(), pages: knownPages() }));
route("POST", /^\/api\/fields$/, async (req) => createField((await readJson(req)).name));
route("PATCH", /^\/api\/fields\/pages\/([\w-]+)$/, async (req, [pageId]) => { assignPage(pageId, String((await readJson(req)).fieldId ?? "")); return { ok: true }; });
route("PATCH", /^\/api\/fields\/([\w-]+)$/, async (req, [x]) => updateField(x, await readJson(req)));
route("DELETE", /^\/api\/fields\/([\w-]+)$/, async (_r, [x]) => { await deleteField(x); return { ok: true }; });
