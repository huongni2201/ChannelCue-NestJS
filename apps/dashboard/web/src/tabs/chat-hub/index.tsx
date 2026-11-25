import type { ComponentType } from "react";
import { BotTesterPage } from "./bot-tester";
import { ConnectionsPage } from "./connections";
import { ChatHubProvider } from "./context";
import { DocumentsPage } from "./documents";
import { LearningPage } from "./learning";
import { ReplySettingsPage } from "./reply-settings";

const tab = (Page: ComponentType) => () => <ChatHubProvider><Page /></ChatHubProvider>;

export const ChatHubConnectionsTab = tab(ConnectionsPage);
export const ChatHubReplySettingsTab = tab(ReplySettingsPage);
export const ChatHubDocumentsTab = tab(DocumentsPage);
export const ChatHubLearningTab = tab(LearningPage);
export const ChatHubBotTesterTab = tab(BotTesterPage);
