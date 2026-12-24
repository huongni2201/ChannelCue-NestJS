import { route } from "../router.js";
import { getDb } from "../../../../infrastructure/store.js";
import { getPacks, getOp } from "../../platforms/ops.js";

// Routes /api: platforms. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
route("GET", /^\/api\/ops$/, async () => {
  const d = getDb();
  return getPacks({ customOps: d.customOps });
});

route("GET", /^\/api\/ops\/([\w-]+)\/([\w.-]+)$/, async (_req, [platform, opId]) => {
  const d = getDb();
  const op = getOp(platform, opId, { customOps: d.customOps });
  if (!op) return { status: 404, body: { error: "không tìm thấy op" } };
  return op;
});
