import type { Platform } from "./types.ts";

export const facebook: Platform = {
  key: "facebook",
  label: "Facebook",
  cookieDomain: ".facebook.com",
  hosts: ["facebook.com"],
  required: ["c_user", "xs"],
  loginUrl: "https://www.facebook.com/",
};
