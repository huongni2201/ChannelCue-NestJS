import type { ComponentType } from "react";
import { BusinessProfileCard } from "./business-profile-card";
import { BotTesterPage } from "./bot-tester";
import { ConnectionsPage } from "./connections";
import { ChatHubProvider } from "./context";
import { DocumentsPage } from "./documents";
import { FieldsCard } from "./fields-card";
import { LearningPage } from "./learning";
import { ReplySettingsPage } from "./reply-settings";
import { CustomersPage } from "./customers";
import { InboxPage } from "./inbox";
import { StaffPage } from "./staff";
import { TagsTemplatesPage } from "./tags-templates";

const tab = (Page: ComponentType, poll = false) => () => <ChatHubProvider poll={poll}><Page /></ChatHubProvider>;

const ProfileCardTab = tab(BusinessProfileCard);
export const BusinessProfileTab = () => <div className="grid gap-3.5"><FieldsCard /><ProfileCardTab /></div>;
export const ChatHubInboxTab = tab(InboxPage, true);

export const ChatHubConnectionsTab = tab(ConnectionsPage);
export const ChatHubReplySettingsTab = tab(ReplySettingsPage);
export const ChatHubDocumentsTab = tab(DocumentsPage);
export const ChatHubLearningTab = tab(LearningPage);
export const ChatHubBotTesterTab = tab(BotTesterPage);
export const ChatHubCustomersTab = tab(CustomersPage);
export const ChatHubTagsTemplatesTab = tab(TagsTemplatesPage);
export const ChatHubStaffTab = tab(StaffPage);
