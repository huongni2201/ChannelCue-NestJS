import { useCallback, useEffect, useState } from "react";
import { api } from "@/dashboard/api";
import { useApp } from "@/dashboard/app-context";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { toast } from "@/shared/ui/toast";

type HealthStatus = "ok" | "expired" | "checkpoint" | "resting" | "error";

interface Health {
  status: HealthStatus;
  note: string;
  checkedAt: string;
  nextAt: string;
}

interface AccountHealth {
  id: string;
  label: string;
  health: Health | null;
}

function formatTime(iso?: string): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  return new Date(ms).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

export function HealthCard() {
  const { state, reload } = useApp();
  const [items, setItems] = useState<AccountHealth[]>([]);
  const [checking, setChecking] = useState<Record<string, boolean>>({});

  const fbKey = (state?.accounts ?? [])
    .filter((a) => a.platform === "facebook")
    .map((a) => a.id)
    .join(",");

  const load = useCallback(async () => {
    try {
      const r = await api<{ accounts: AccountHealth[] }>("GET", "/api/accounts/health");
      setItems(r.accounts ?? []);
    } catch {
      setItems([]);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api<{ accounts: AccountHealth[] }>("GET", "/api/accounts/health")
      .then((r) => {
        if (!cancelled) setItems(r.accounts ?? []);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [fbKey]);

  const recheck = async (item: AccountHealth) => {
    setChecking((prev) => ({ ...prev, [item.id]: true }));
    try {
      const h = await api<Health>("POST", `/api/accounts/${item.id}/health`);
      toast(h.status === "ok" ? `${item.label}: tài khoản ổn` : `${item.label}: ${h.note || h.status}`);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setChecking((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      await load();
      void reload();
    }
  };

  if (!items.length) return null;

  const issues = items.filter((a) => a.health && a.health.status !== "ok");
  if (issues.length > 0) {
    return (
      <Card role="alert" className="border-destructive-border bg-destructive-soft p-3.5 md:p-4">
        <div className="mb-2 text-[13px] font-semibold text-destructive">Cảnh báo tài khoản Facebook</div>
        <div className="divide-y divide-destructive-border/60">
          {issues.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <span className="font-medium text-foreground">{item.label}</span>
                <span className="text-muted-foreground"> · </span>
                <span className="text-destructive">{item.health?.note || item.health?.status}</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                  {formatTime(item.health?.checkedAt)}
                </span>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={!!checking[item.id]}
                  onClick={() => recheck(item)}
                >
                  {checking[item.id] ? "Đang kiểm…" : "Kiểm lại ngay"}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Card>
    );
  }

  const checked = items.filter((a) => a.health !== null);
  if (!checked.length) {
    const first = items[0];
    return (
      <Card className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm text-muted-foreground">
        <span>{items.length} tài khoản Facebook · chưa kiểm tra</span>
        <Button size="sm" disabled={!!checking[first.id]} onClick={() => recheck(first)}>
          {checking[first.id] ? "Đang kiểm…" : "Kiểm lại ngay"}
        </Button>
      </Card>
    );
  }

  let latestMs = 0;
  let latestIso = "";
  for (const item of checked) {
    const ms = Date.parse(item.health?.checkedAt ?? "");
    if (Number.isFinite(ms) && ms >= latestMs) {
      latestMs = ms;
      latestIso = item.health?.checkedAt ?? "";
    }
  }

  const countText = checked.length === items.length ? `${items.length}` : `${checked.length}/${items.length}`;
  return (
    <Card className="border-primary/30 bg-primary-soft px-4 py-2.5 text-sm font-medium text-success">
      {countText} tài khoản đều ổn · kiểm lúc {formatTime(latestIso)}
    </Card>
  );
}
