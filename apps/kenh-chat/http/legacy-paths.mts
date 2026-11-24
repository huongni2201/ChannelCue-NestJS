// URL cũ (tiếng Việt) → URL mới. Chỉ để máy đã cài và bảng quản lý ngoài repo vẫn gọi được; route chỉ đăng ký tên mới.
export const LEGACY_API_PATHS: Record<string, string> = {
  "/api/dang-nhap": "/api/login", "/api/dang-xuat": "/api/logout", "/api/tu-noi": "/api/auto-login",
  "/api/trang-thai": "/api/status", "/api/cau-hinh": "/api/config",
  "/api/hop-thu": "/api/inbox", "/api/hop-thu/tin": "/api/inbox/messages", "/api/hop-thu/gui": "/api/inbox/send",
  "/api/hop-thu/ghi-nho": "/api/inbox/memory", "/api/hop-thu/tiep-quan": "/api/inbox/takeover", "/api/hop-thu/the": "/api/inbox/tags",
  "/api/hop-thu/xong": "/api/inbox/resolved", "/api/hop-thu/ghi-chu": "/api/inbox/note", "/api/hop-thu/giao": "/api/inbox/assign",
  "/api/hoc": "/api/learning", "/api/hoc/sua": "/api/learning/review",
  "/api/tai-lieu": "/api/documents", "/api/tai-lieu/pdf": "/api/documents/pdf", "/api/tai-lieu/office": "/api/documents/office", "/api/tai-lieu/xoa": "/api/documents/delete",
  "/api/thu": "/api/bot-test", "/api/nhan-vien": "/api/staff", "/api/khach-hang": "/api/customers", "/api/thong-ke": "/api/stats",
  "/api/nhat-ky": "/api/journal", "/api/ten-mien": "/api/custom-domain", "/api/the-mau": "/api/tags-templates", "/api/zalo/ngat": "/api/zalo/disconnect",
};

/** Tham số query cũ → mới, chỉ áp dụng khi người gọi dùng URL cũ. */
const LEGACY_QUERY: Record<string, string> = { khoa: "key", tim: "search", ngay: "days", the: "tag", sdt: "withPhone", tk: "account", ten: "name" };

export function upgradeLegacyRequest(url: URL): string {
  const next = LEGACY_API_PATHS[url.pathname];
  if (!next) return url.pathname;
  for (const [old, name] of Object.entries(LEGACY_QUERY)) if (url.searchParams.has(old) && !url.searchParams.has(name)) url.searchParams.set(name, url.searchParams.get(old)!);
  return next;
}
