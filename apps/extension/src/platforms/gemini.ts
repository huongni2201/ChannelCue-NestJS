import type { Platform } from "./types.ts";

export const gemini: Platform = {
  key: "gemini",
  label: "Gemini",
  cookieDomain: ".google.com",
  hosts: ["gemini.google.com"],
  required: ["__Secure-1PSID"],
  loginUrl: "https://gemini.google.com/",
};
