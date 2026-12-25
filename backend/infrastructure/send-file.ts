import fs from "node:fs";
import type { ServerResponse } from "node:http";
import { pipeline } from "node:stream";

/** Gửi một tệp, có Range và Content-Length. Lỗi đĩa hay người dùng rời trang không làm sập backend, không rò handle. */
export function sendFile(res: ServerResponse, file: string, headers: Record<string, string> = {}) {
  let fd: number | undefined;
  let size: number;
  try {
    fd = fs.openSync(file, "r");
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw Object.assign(new Error("không phải tệp"), { code: "ENOENT" });
    size = stat.size;
  } catch (err) {
    if (fd !== undefined) fs.closeSync(fd);
    res.writeHead((err as NodeJS.ErrnoException).code === "ENOENT" ? 404 : 500);
    res.end();
    return;
  }
  const range = /bytes=(\d+)-(\d*)/.exec(res.req?.headers.range || "");
  const start = range ? Number(range[1]) : 0;
  const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (range && start > end) {
    fs.closeSync(fd);
    res.writeHead(416, { ...headers, "Content-Range": `bytes */${size}` });
    res.end();
    return;
  }
  res.writeHead(range ? 206 : 200, {
    ...headers,
    "Accept-Ranges": "bytes",
    "Content-Length": size ? end - start + 1 : 0,
    ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
  });
  // Lỗi giữa chừng: pipeline đóng tệp và huỷ response; header đã gửi nên không còn gì để báo.
  pipeline(fs.createReadStream(file, { fd, ...(size ? { start, end } : {}) }), res, () => {});
}
