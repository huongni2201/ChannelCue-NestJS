// Dòng nhắc khi lĩnh vực đang chọn chưa có hồ sơ, tức AI chưa biết shop bán gì.
import { useEffect } from "react";
import { useRemote } from "@/shared/lib/use-remote";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { get } from "./api";
import { PROFILE_EVENT } from "./badge-events";
import { navigateTo } from "./navigation";

export function needsProfile(s: { data?: { industry?: string }; error?: string; loading: boolean }): boolean {
  return !s.loading && !s.error && !!s.data && !s.data.industry;
}

const readProfile = (signal: AbortSignal) => get<{ industry?: string }>("/api/business", signal);

export function ProfileReminder() {
  const profile = useRemote(readProfile);
  const { reload } = profile;
  useEffect(() => {
    const refresh = () => void reload();
    window.addEventListener(PROFILE_EVENT, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener(PROFILE_EVENT, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [reload]);
  // Đang tải lại thì giữ theo dữ liệu cũ để dòng nhắc không chớp mỗi lần quay lại cửa sổ.
  if (!needsProfile({ ...profile, loading: profile.loading && !profile.data })) return null;
  return (
    <Alert className="my-0 flex flex-wrap items-center justify-between gap-2">
      <span>AI chưa biết lĩnh vực này bán gì nên dễ viết chung chung.</span>
      <Button size="sm" onClick={() => navigateTo("business-profile")}>Điền hồ sơ</Button>
    </Alert>
  );
}
