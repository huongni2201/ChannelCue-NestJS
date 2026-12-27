import { accountDialog } from "@/dashboard/accounts";

/** "Thêm kênh" và "Thêm tài khoản" là một việc: cùng mở một hộp thoại. */
export const openAddChannel = () => accountDialog.set({ kind: "add" });
