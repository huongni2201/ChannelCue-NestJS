// Entry of admin.html: the chat-hub pages as one standalone app (/chat-hub/admin, or /admin when chat-hub runs on its own port).
// Built from the same sources as the Dashboard so the two cannot drift apart.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import { setApiBase } from "@/tabs/chat-hub/context";
import { App } from "./app";

// Served as /chat-hub/admin by ChannelCue, or as /admin by chat-hub on its own port.
setApiBase(location.pathname.match(/^\/chat-hub(?=\/|$)/)?.[0] ?? "");
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
