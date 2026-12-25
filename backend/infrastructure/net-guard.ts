import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

// Địa chỉ nội bộ/dành riêng: dùng chung cho mọi chỗ tải link do người ngoài đưa.
// BlockList phân tích địa chỉ (mọi cách viết) và áp luật IPv4 cho cả dạng ::ffff:a.b.c.d.
const PRIVATE = new net.BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) PRIVATE.addSubnet(address, prefix, "ipv4");
for (const [address, prefix] of [
  ["::", 96],                                            // ::, ::1 và dạng IPv4-compatible cũ
  ["::ffff:0:0:0", 96], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["2002::", 16], ["2001::", 32],   // chuyển tiếp: translated, NAT64, 6to4, Teredo
  ["100::", 64], ["2001:db8::", 32], ["3fff::", 20], ["5f00::", 16],
  ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8],
] as const) PRIVATE.addSubnet(address, prefix, "ipv6");

export function isPrivateIp(rawIp: string): boolean {
  const ip = String(rawIp || "").trim().replace(/^\[|\]$/g, "").split("%")[0];
  const family = net.isIP(ip);
  return !family || PRIVATE.check(ip, family === 4 ? "ipv4" : "ipv6");
}

// `lookup` của chính kết nối: IP được kiểm đúng là IP sẽ nối tới, DNS đổi câu trả lời giữa chừng không lọt.
// IP viết thẳng trong URL không qua lookup: nơi gọi vẫn phải kiểm trước.
const publicLookup: net.LookupFunction = (hostname, options, done) => {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return done(error, "");
    if (!addresses.length || addresses.some((a) => isPrivateIp(a.address))) return done(new Error("địa chỉ không hợp lệ"), "");
    if (options.all) return done(null, addresses);
    done(null, addresses[0].address, addresses[0].family);
  });
};

/** Agent cho mọi request tới link do người ngoài đưa. */
export const publicAgents = { http: new http.Agent({ lookup: publicLookup }), https: new https.Agent({ lookup: publicLookup }) };

// Cloudflare gửi cf-connecting-ip; Caddy/nginx và các đường hầm khác gửi một trong các header chuyển tiếp còn lại.
// shortcut: đường hầm không gửi header nào và đổi Host thành 127.0.0.1 thì vẫn lọt; cần thì tách cổng riêng cho webhook.
const FORWARD_HEADERS = ["cf-connecting-ip", "x-real-ip", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "forwarded", "true-client-ip"];
export const isForwarded = (headers: Record<string, unknown>) => FORWARD_HEADERS.some((name) => !!headers[name]);
