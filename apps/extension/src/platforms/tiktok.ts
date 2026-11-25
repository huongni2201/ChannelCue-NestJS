import type { Platform } from "./types.ts";

export const tiktok: Platform = {
  key: "tiktok",
  label: "TikTok",
  cookieDomain: ".tiktok.com",
  hosts: ["tiktok.com"],
  required: ["sessionid"],
  loginUrl: "https://www.tiktok.com/",
};
