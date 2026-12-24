import { listConnectedFacebookPages, type ConnectedFacebookPage } from "../../chat-hub/public-api.mjs";

export type FacebookPage = ConnectedFacebookPage;

/** Page đã nối trong Kênh Chat, hỏi qua public-api của chat-hub (không đọc tệp cấu hình của nó). */
export const listFacebookPages = (file?: string): FacebookPage[] => listConnectedFacebookPages(file);

/** Bản an toàn để trả ra giao diện: không có token. */
export const publicPages = (pages: FacebookPage[]): { id: string; name: string }[] => pages.map(({ id, name }) => ({ id, name }));
