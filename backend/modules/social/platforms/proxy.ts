import net from "node:net";
import tls from "node:tls";
import zlib from "node:zlib";

/**
 * Minimal HTTP(S)-proxy client so the app keeps zero npm dependencies.
 * Supports http:// and https:// proxies (CONNECT tunnelling for https targets,
 * absolute-URI for http targets) and socks5:// / socks5h:// proxies (RFC 1928,
 * user/pass per RFC 1929). The target hostname is always resolved by the proxy.
 */

const BAD_PROXY = "proxy sai định dạng — dùng host:port, host:port:user:pass hoặc http://user:pass@host:port";

/** Đưa mọi dạng proxy người bán hay đưa về một URL. Sai thì ném lỗi: không bao giờ lặng lẽ đi thẳng bằng IP thật. */
export function normalizeProxy(input: unknown): string {
  const text = String(input || "").trim();
  if (!text) return "";
  const scheme = /^([a-z0-9]+):\/\//i.exec(text)?.[1].toLowerCase();
  const rest = scheme ? text.slice(scheme.length + 3) : text;
  const sold = /^([^\s:/@]+):(\d{1,5}):([^\s:/@]+):([^\s/@]+)$/.exec(rest);
  const address = sold ? `${encodeURIComponent(sold[3])}:${encodeURIComponent(sold[4])}@${sold[1]}:${sold[2]}` : rest.replace(/\/$/, "");
  const protocol = scheme || "http";
  if (!["http", "https", "socks5", "socks5h"].includes(protocol) || /\s/.test(address) || (!scheme && !/:\d{1,5}$/.test(address))) throw new Error(BAD_PROXY);
  try {
    const u = new URL(`${protocol}://${address}`);
    if (!u.hostname || (u.pathname && u.pathname !== "/")) throw new Error(BAD_PROXY);
  } catch { throw new Error(BAD_PROXY); }
  return `${protocol}://${address}`;
}

function parseProxy(proxyUrl: string) {
  const u = new URL(normalizeProxy(proxyUrl));
  const socks = u.protocol === "socks5:" || u.protocol === "socks5h:";
  const secure = u.protocol === "https:";
  const user = u.username ? decodeURIComponent(u.username) : null;
  return {
    host: u.hostname,
    port: Number(u.port || (socks ? 1080 : secure ? 443 : 80)),
    secure,
    socks,
    user,
    pass: decodeURIComponent(u.password),
    auth: !socks && u.username ? `Basic ${Buffer.from(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`).toString("base64")}` : null,
  };
}

function connectProxy(proxy: ReturnType<typeof parseProxy>, timeoutMs: number) {
  return new Promise<import("node:net").Socket>((resolve, reject) => {
    const socket = proxy.secure
      ? tls.connect({ host: proxy.host, port: proxy.port, servername: proxy.host })
      : net.connect({ host: proxy.host, port: proxy.port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`proxy connect timeout after ${timeoutMs}ms`));
    }, timeoutMs);
    socket.once(proxy.secure ? "secureConnect" : "connect", () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once("error", (err) => {
      clearTimeout(timer);
      reject(new Error(`proxy connect failed: ${err.message}`));
    });
  });
}

/** Read a SOCKS reply once `total(buffer)` says how many bytes it needs (0 = unknown yet). */
function socksReply(socket: import("node:net").Socket, timeoutMs: number, total: (b: Buffer) => number) {
  return new Promise<Buffer>((resolve, reject) => {
    let buf = Buffer.alloc(0);
    const done = (err?: Error, out?: Buffer) => {
      clearTimeout(timer);
      socket.off("data", onData);
      socket.off("error", onError);
      socket.off("close", onClose);
      if (err) reject(err);
      else resolve(out!);
    };
    const onData = (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      const n = total(buf);
      if (n && buf.length >= n) done(undefined, buf.subarray(0, n));
    };
    const onError = (err: Error) => done(new Error(`socks5 failed: ${err.message}`));
    const onClose = () => done(new Error("socks5 proxy closed the connection"));
    const timer = setTimeout(() => done(new Error(`socks5 timeout after ${timeoutMs}ms`)), timeoutMs);
    socket.on("data", onData);
    socket.once("error", onError);
    socket.once("close", onClose);
  });
}

/** SOCKS5 CONNECT handshake; afterwards `socket` is a raw tunnel to host:port. */
async function socks5Connect(socket: import("node:net").Socket, proxy: ReturnType<typeof parseProxy>, host: string, port: number, timeoutMs: number) {
  const hostBytes = Buffer.from(host);
  if (hostBytes.length > 255) throw new Error("socks5: hostname too long");
  const methods = proxy.user !== null ? [0x00, 0x02] : [0x00];
  socket.write(Buffer.from([5, methods.length, ...methods]));
  const choice = await socksReply(socket, timeoutMs, () => 2);
  if (choice[0] !== 5 || choice[1] === 0xff) throw new Error("socks5: proxy rejected the authentication methods");
  if (choice[1] === 0x02) {
    const u = Buffer.from(proxy.user ?? "");
    const p = Buffer.from(proxy.pass);
    if (u.length > 255 || p.length > 255) throw new Error("socks5: username or password too long");
    socket.write(Buffer.concat([Buffer.from([1, u.length]), u, Buffer.from([p.length]), p]));
    const auth = await socksReply(socket, timeoutMs, () => 2);
    if (auth[1] !== 0) throw new Error("socks5: wrong username or password");
  }
  socket.write(Buffer.concat([Buffer.from([5, 1, 0, 3, hostBytes.length]), hostBytes, Buffer.from([port >> 8, port & 255])]));
  // VER REP RSV ATYP ADDR PORT: 10 bytes for IPv4, 22 for IPv6, 7 + len for a domain.
  const reply = await socksReply(socket, timeoutMs, (b) => (b.length < 5 ? 0 : b[3] === 1 ? 10 : b[3] === 4 ? 22 : 7 + b[4]));
  if (reply[1] !== 0) throw new Error(`socks5 connect failed: reply code ${reply[1]}`);
}

function decodeBody(buf: Buffer, encoding: string) {
  const enc = String(encoding || "").toLowerCase().trim();
  try {
    if (enc === "gzip" || enc === "x-gzip") return zlib.gunzipSync(buf);
    if (enc === "br") return zlib.brotliDecompressSync(buf);
    if (enc === "deflate") return zlib.inflateSync(buf);
  } catch {
    // fall through with raw bytes
  }
  return buf;
}

/** Read only the response head (used for CONNECT: no body follows). */
function readHead(socket: import("node:net").Socket, timeoutMs: number) {
  return new Promise<{ status: number; statusText: string }>((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    let settled = false;
    const timer = setTimeout(() => fail(new Error(`proxy head timeout after ${timeoutMs}ms`)), timeoutMs);
    function fail(err: unknown) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      reject(err);
    }
    function onData(chunk: Buffer) {
      buffer = Buffer.concat([buffer, chunk]);
      const headEnd = buffer.indexOf("\r\n\r\n");
      if (headEnd === -1) return;
      settled = true;
      clearTimeout(timer);
      socket.removeListener("data", onData);
      const head = buffer.subarray(0, headEnd).toString("latin1");
      const lines = head.split("\r\n");
      const m = (lines[0] || "").match(/^HTTP\/\d(?:\.\d)?\s+(\d+)\s*(.*)$/);
      resolve({ status: m ? Number(m[1]) : 0, statusText: m ? m[2].trim() : "" });
    }
    socket.on("data", onData);
    socket.once("error", fail);
  });
}

/** Parse a raw HTTP/1.1 response from a socket. */
function readResponse(socket: import("node:net").Socket, timeoutMs: number) {
  return new Promise<ReturnType<typeof parseRawResponse>>((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    let settled = false;
    const timer = setTimeout(() => fail(new Error(`response timeout after ${timeoutMs}ms`)), timeoutMs);

    function fail(err: unknown) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      reject(err);
    }

    function finish() {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        resolve(parseRawResponse(buffer));
      } catch (err) {
        reject(err);
      }
    }

    function onData(chunk: Buffer) {
      buffer = Buffer.concat([buffer, chunk]);
      const headEnd = buffer.indexOf("\r\n\r\n");
      if (headEnd === -1) return;
      const head = buffer.subarray(0, headEnd).toString("latin1");
      const lines = head.split("\r\n");
      const headers: Record<string, string | string[]> & { "set-cookie"?: string[] } = {};
      let contentLength: number | null = null;
      let chunked = false;
      for (const line of lines.slice(1)) {
        const idx = line.indexOf(":");
        if (idx === -1) continue;
        const name = line.slice(0, idx).trim().toLowerCase();
        const value = line.slice(idx + 1).trim();
        if (name === "content-length") contentLength = Number(value);
        if (name === "transfer-encoding" && /chunked/i.test(value)) chunked = true;
        if (name === "set-cookie") (headers["set-cookie"] ||= []).push(value);
        else headers[name] = value;
      }
      const bodyStart = headEnd + 4;
      if (chunked) {
        if (!isCompleteChunked(buffer.subarray(bodyStart))) return;
      } else if (contentLength === null) {
        // No length: assume connection-close semantics; wait for stream end.
        return;
      } else if (buffer.length - bodyStart < contentLength) {
        return;
      }
      finish();
    }

    socket.on("data", onData);
    socket.once("error", (err: Error) => fail(err));
    socket.once("end", finish);
    socket.once("close", finish);
  });
}

function isCompleteChunked(buf: Buffer) {
  let i = 0;
  while (true) {
    const lineEnd = buf.indexOf("\r\n", i);
    if (lineEnd === -1) return false;
    const size = parseInt(buf.subarray(i, lineEnd).toString("latin1"), 16);
    if (Number.isNaN(size)) return false;
    if (size === 0) return buf.length >= lineEnd + 4;
    i = lineEnd + 2 + size + 2;
    if (i > buf.length) return false;
  }
}

function parseRawResponse(buffer: Buffer) {
  const headEnd = buffer.indexOf("\r\n\r\n");
  const head = buffer.subarray(0, headEnd).toString("latin1");
  const lines = head.split("\r\n");
  const statusLine = lines[0] || "";
  const m = statusLine.match(/^HTTP\/\d(?:\.\d)?\s+(\d+)\s*(.*)$/);
  const status = m ? Number(m[1]) : 0;
  const statusText = m ? m[2].trim() : "";
  const headers: Record<string, string | string[]> & { "set-cookie"?: string[] } = {};
  for (const line of lines.slice(1)) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const name = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (name === "set-cookie") (headers["set-cookie"] ||= []).push(value);
    else headers[name] = value;
  }
  let bodyBuf = buffer.subarray(headEnd + 4);
  const chunked = /chunked/i.test(String(headers["transfer-encoding"] || ""));
  if (chunked) bodyBuf = dechunk(bodyBuf);
  else if (headers["content-length"]) bodyBuf = bodyBuf.subarray(0, Number(headers["content-length"]));
  const decoded = decodeBody(bodyBuf, String(headers["content-encoding"] || ""));
  return { status, statusText, headers, bodyBuffer: decoded };
}

function dechunk(buf: Buffer) {
  const parts: Buffer[] = [];
  let i = 0;
  while (i < buf.length) {
    const lineEnd = buf.indexOf("\r\n", i);
    if (lineEnd === -1) break;
    const size = parseInt(buf.subarray(i, lineEnd).toString("latin1"), 16);
    if (!size) break;
    parts.push(buf.subarray(lineEnd + 2, lineEnd + 2 + size));
    i = lineEnd + 2 + size + 2;
  }
  return Buffer.concat(parts);
}

export async function requestViaProxy(proxyUrl: string, { url, method = "GET", headers = {}, body = null as string | Uint8Array | null, timeoutMs = 30000 }: {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array | null | null;
  timeoutMs?: number;
}) {
  const proxy = parseProxy(proxyUrl);
  const target = new URL(url);
  const isHttps = target.protocol === "https:";
  const port = Number(target.port || (isHttps ? 443 : 80));
  const host = target.hostname;

  let socket = await connectProxy(proxy, timeoutMs);

  if (proxy.socks) {
    try {
      await socks5Connect(socket, proxy, host, port, timeoutMs);
    } catch (err) {
      socket.destroy();
      throw err;
    }
  }

  if (isHttps && !proxy.socks) {
    const connectHeaders = [`CONNECT ${host}:${port} HTTP/1.1`, `Host: ${host}:${port}`];
    if (proxy.auth) connectHeaders.push(`Proxy-Authorization: ${proxy.auth}`);
    socket.write(`${connectHeaders.join("\r\n")}\r\n\r\n`);
    const connectResp = await readHead(socket, timeoutMs);
    if (connectResp.status !== 200) {
      socket.destroy();
      throw new Error(`proxy CONNECT failed: ${connectResp.status} ${connectResp.statusText}`);
    }
  }

  if (isHttps) {
    const raw = socket;
    socket = await new Promise<import("node:tls").TLSSocket>((resolve, reject) => {
      // readResponse may have detached listeners; reuse the existing socket stream.
      const tlsSocket = tls.connect({ socket: raw, servername: host });
      const fail = (message: string) => {
        clearTimeout(timer);
        tlsSocket.destroy();
        raw.destroy();
        reject(new Error(message));
      };
      const onClose = () => fail("tls via proxy failed: connection closed");
      const timer = setTimeout(() => fail(`tls via proxy timeout after ${timeoutMs}ms`), timeoutMs);
      tlsSocket.once("secureConnect", () => {
        clearTimeout(timer);
        tlsSocket.off("close", onClose);
        resolve(tlsSocket);
      });
      tlsSocket.on("error", (err) => fail(`tls via proxy failed: ${err.message}`));
      tlsSocket.once("close", onClose);
    });
  }

  // Over a SOCKS tunnel the proxy is invisible, so http targets use origin-form like https ones.
  const path = isHttps || proxy.socks ? `${target.pathname}${target.search}` : target.href;
  const lines = [`${method} ${path} HTTP/1.1`, `Host: ${target.host}`];
  const finalHeaders = { ...headers };
  // Plain http goes through the proxy itself; https already authenticated on CONNECT, and the target must not see it.
  if (proxy.auth && !isHttps) finalHeaders["proxy-authorization"] = proxy.auth;
  if (body != null && finalHeaders["content-length"] === undefined) {
    finalHeaders["content-length"] = String(Buffer.byteLength(body));
  }
  for (const [k, v] of Object.entries(finalHeaders)) {
    if (v === undefined || v === null) continue;
    lines.push(`${k}: ${v}`);
  }
  const payload = `${lines.join("\r\n")}\r\n\r\n`;
  socket.write(Buffer.concat([Buffer.from(payload, "latin1"), body != null ? Buffer.from(body) : Buffer.alloc(0)]));
  const resp = await readResponse(socket, timeoutMs);
  socket.destroy();
  return resp;
}