export interface Platform {
  key: string;
  label: string;
  /** Domain cookie đọc bằng chrome.cookies.getAll. */
  cookieDomain: string;
  /** Tab có hostname trùng/hậu tố các host này thuộc nền tảng này. */
  hosts: string[];
  /** Cookie phải có mới coi là đã đăng nhập (khớp cả dạng tách `.0/.1`). */
  required: string[];
  loginUrl: string;
}
