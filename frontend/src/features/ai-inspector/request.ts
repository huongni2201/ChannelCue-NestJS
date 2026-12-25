// Đọc payload gửi nhà cung cấp (kiểu `unknown`) mà không làm phẳng cấu trúc của nó; tìm trong cây JSON. Thuần.

export interface Part { kind: "text" | "media" | "data"; text: string }
export interface Block { field: string; role: string | null; parts: Part[] }

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const MEDIA_TYPES = new Set(["image", "image_url", "input_image", "audio", "input_audio", "video", "video_url", "file", "input_file"]);
const MEDIA_KEYS = ["inlineData", "inline_data", "fileData", "file_data", "image_url", "video_url", "audio_url"];
const MEDIA_URL = /^https?:\/\/\S+\.(?:png|jpe?g|gif|webp|avif|mp4|webm|mov|mp3|wav|ogg)(?:\?\S*)?$/i;

/** Mô tả ảnh/tệp bằng metadata. Không bao giờ tải URL, không hiện dữ liệu base64. */
function mediaText(v: unknown): string {
  if (typeof v === "string") {
    const data = /^data:([^;,]*)/.exec(v);
    return data ? `Dữ liệu nhúng ${data[1] || "không rõ loại"}, ${v.length.toLocaleString("vi-VN")} ký tự` : `URL (không tải): ${v.slice(0, 200)}`;
  }
  if (!isRecord(v)) return "Tệp đa phương tiện";
  const inner = MEDIA_KEYS.map((key) => v[key]).find((x) => x != null);
  if (inner != null) return mediaText(inner);
  const url = v.url ?? v.fileUri ?? v.file_uri;
  if (typeof url === "string") return mediaText(url);
  const mime = v.mimeType ?? v.mime_type ?? v.media_type ?? v.type;
  const size = typeof v.data === "string" ? `, ${v.data.length.toLocaleString("vi-VN")} ký tự base64` : "";
  return `${typeof mime === "string" ? mime : "Tệp đa phương tiện"}${size}`;
}

const isMediaString = (s: string) => s.startsWith("data:") || MEDIA_URL.test(s);

function toPart(v: unknown): Part {
  if (typeof v === "string") return isMediaString(v) ? { kind: "media", text: mediaText(v) } : { kind: "text", text: v };
  if (isRecord(v)) {
    if ((typeof v.type === "string" && MEDIA_TYPES.has(v.type)) || MEDIA_KEYS.some((key) => key in v)) return { kind: "media", text: mediaText(v) };
    if (typeof v.text === "string") return { kind: "text", text: v.text };
  }
  return { kind: "data", text: JSON.stringify(v, null, 2) ?? "undefined" };
}

const toParts = (v: unknown): Part[] => Array.isArray(v) ? v.map(toPart) : [toPart(v)];

function messageBlock(field: string, message: Record<string, unknown>): Block {
  const { role, content, parts, ...rest } = message;
  const body = content ?? parts;
  return {
    field, role: typeof role === "string" ? role : null,
    parts: [...(body == null ? [] : toParts(body)), ...(Object.keys(rest).length ? [toPart(rest)] : [])],
  };
}

const isMessageList = (v: unknown): v is Record<string, unknown>[] =>
  Array.isArray(v) && v.length > 0 && v.every((m) => isRecord(m) && typeof m.role === "string");

/** Đi theo đúng thứ tự khoá của payload; mảng message được tách từng message, khoá khác giữ tên gốc. */
export function providerBlocks(request: unknown): Block[] {
  if (request == null) return [];
  if (typeof request === "string") return [{ field: "prompt", role: null, parts: [{ kind: "text", text: request }] }];
  if (isMessageList(request)) return request.map((m, i) => messageBlock(`[${i}]`, m));
  if (!isRecord(request)) return [{ field: "request", role: null, parts: toParts(request) }];
  return Object.entries(request).flatMap(([field, value]): Block[] => {
    if (value === undefined) return [];
    if (isMessageList(value)) return value.map((m, i) => messageBlock(`${field}[${i}]`, m));
    return [{ field, role: null, parts: toParts(value) }];
  });
}

/** Chuỗi prompt khi payload là prompt dạng chữ; null nếu payload có cấu trúc. */
export function requestText(request: unknown) {
  if (typeof request === "string") return request;
  return isRecord(request) && typeof request.prompt === "string" ? request.prompt : null;
}

/** Đường dẫn ($.a.0.b) của mọi nút khớp `query` kèm toàn bộ nút cha, để mở đúng nhánh. */
export function jsonMatches(value: unknown, query: string): Set<string> {
  const needle = query.trim().toLocaleLowerCase("vi");
  const found = new Set<string>();
  if (!needle) return found;
  const walk = (node: unknown, path: string, key: string): boolean => {
    let hit = key.toLocaleLowerCase("vi").includes(needle);
    if (node !== null && typeof node === "object") {
      for (const [k, v] of Object.entries(node)) hit = walk(v, `${path}.${k}`, Array.isArray(node) ? "" : k) || hit;
    } else hit = hit || String(node).toLocaleLowerCase("vi").includes(needle);
    if (hit) found.add(path);
    return hit;
  };
  walk(value, "$", "");
  return found;
}
