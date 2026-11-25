import type { Platform } from "./types.ts";

export const chatgpt: Platform = {
  key: "chatgpt",
  label: "ChatGPT",
  cookieDomain: ".chatgpt.com",
  hosts: ["chatgpt.com", "chat.openai.com"],
  required: ["__Secure-next-auth.session-token"],
  loginUrl: "https://chatgpt.com/",
};
