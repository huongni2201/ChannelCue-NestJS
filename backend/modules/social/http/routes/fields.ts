import { route, readJson } from "../router.js";
import { addField, deleteField, listFields, updateField } from "../../../../infrastructure/fields.js";
import type { PageInfo } from "../../../../../shared/fields.js";

// Routes /api: lĩnh vực. Kiểm tra đầu vào và câu báo lỗi nằm ở infrastructure/fields.ts.
route("GET", /^\/api\/fields$/, async () => ({ fields: listFields(), pages: [] as PageInfo[] }));
route("POST", /^\/api\/fields$/, async (req) => addField((await readJson(req)).name));
route("PATCH", /^\/api\/fields\/([\w-]+)$/, async (req, [x]) => updateField(x, await readJson(req)));
route("DELETE", /^\/api\/fields\/([\w-]+)$/, async (_r, [x]) => { await deleteField(x); return { ok: true }; });
