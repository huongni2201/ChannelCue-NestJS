import { useRef, useState } from "react";
import type { CareMode } from "./types";
import { careChanged } from "./badge-events";
import { useDashboardSource } from "./use-dashboard-source";
import { readCare, saveCare } from "./queries";

export function useCare() {
  const { data, replace, error, reload } = useDashboardSource(readCare);
  const [saving, setSaving] = useState(false);
  const pendingWrite = useRef(false);

  const setMode = async (next: CareMode) => {
    if (pendingWrite.current) throw new Error("Đang lưu chế độ chăm sóc");
    pendingWrite.current = true;
    setSaving(true);
    try {
      const saved = await saveCare(next);
      replace(saved);
      careChanged();
      return saved.label;
    } finally {
      pendingWrite.current = false;
      setSaving(false);
    }
  };

  return { mode: data?.mode, pending: data?.pending ?? 0, saving: saving || !data, setMode, error, reload };
}
