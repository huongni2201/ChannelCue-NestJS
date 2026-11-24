export interface TheKhach { id: string; ten: string; mau: string; tu?: string }
export interface CauMau { tat: string; chu: string }
export interface NhanVien { id: string; ten: string }
export interface Toi { vai: "chu" | "nv"; ten?: string; id?: string }
export interface TrangFb { id: string; ten: string; token: string }

export interface CauHinh {
  bat: boolean; khoa: string; model: string; vaiTro: string; toiDaRa: number; modelDuPhong?: string; hanGiay?: number;
  gio: string; ngoaiGio: string; khiLoi: string; chuyenChu?: boolean; cauCho?: string; maChu: string;
  baoChu?: { kenh?: string; ten?: string };
  hoiNhanh?: { khi: string; tra: string }[]; boQua?: unknown[];
  chiaTuDong?: boolean; botImKhiGiao?: boolean;
  zalo: { traLoiNhom: boolean; tenGoi: string };
  zaloOA: { appId?: string; secretKey?: string; oaSecretKey?: string; refreshToken?: string; xacThucNoiDung?: string; xacThucTen?: string };
  facebook: { appSecret?: string; maXacMinh: string; trang?: TrangFb[] };
  telegram: { token: string; traLoiNhom: boolean; tenGoi: string };
  web?: { ten?: string; mau?: string; chao?: string };
  woocommerce?: { biMat?: string };
}

export interface TenMien { ten?: string; tuDat?: boolean; cong?: number; dangChay?: boolean }

export interface TrangThai {
  nhanVien?: NhanVien[]; the?: TheKhach[]; mau?: CauMau[]; toi?: Toi; chuaDoc: number;
  cauHinh: CauHinh & { nhanVien?: NhanVien[]; the?: TheKhach[]; mau?: CauMau[] };
  webhook: { goc?: string; loi?: string; zaloOA: string; facebook: string; woocommerce: string };
  loiOA?: string; loiGoi?: string;
  kenh: Record<string, string>;
  qr?: string; qrTk?: Record<string, string>;
  taiLieu: { ten: string; doan: number; kyTu: number }[];
  diaChiNhanVien?: string[];
  tenMien?: TenMien;
}

export interface Cuoc {
  khoa: string; kenh: string; ma: string; ten?: string; loai?: string | null; chua_doc: number; tin_cuoi: string; luc: number;
  tiep_quan_den: number; giao?: string | null; the: string[] | string; xong?: number | boolean; vai_cuoi?: string; tiepQuan?: boolean;
}
export interface Tin { vai: "khach" | "bot" | "nhan_vien" | "loi" | "ghi_chu"; chu: string; luc: number; nguon?: string }
export interface HocMuc { id: string; hoi: string; tra: string }
export interface KhachDong { khoa: string; kenh: string; ten?: string; nho: Record<string, string>; the: string[]; luc: number; coChat: boolean }
export interface ThongKe {
  nguoi: { ten: string; tin: number; cuoc: number; traLoiTb: number | null }[];
  theoNv: Record<string, { xong: number; cuoc: number }>;
  the: Record<string, number>; chuaTraLoi: number;
}
