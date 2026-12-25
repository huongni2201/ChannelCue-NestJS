import { useState } from "react";
import { api } from "./api";
import { useApp } from "./context";
import { useRemote } from "@/shared/lib/use-remote";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Select, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";

/** Cấu hình AI chạy ngầm, trước đây không có màn hình: chỉ xem, sửa, tắt. Bật lịch và duyệt bài nằm ở bảng /board. */
export function BackgroundAiCard({ models }: { models: [value: string, label: string][] }) {
  const { status, reloadStatus } = useApp();
  const staff = useRemote(api.backgroundAi.staff);
  // Chỉ giữ ô người dùng đã sửa, để trang tự tải lại không đè chữ đang gõ.
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const schedule = status.config.autoSchedule;
  const channels = status.publishingChannels || [];

  const edit = (key: string, value: string) => setEdits((current) => ({ ...current, [key]: value }));
  const save = async (keys: string[], action: () => Promise<unknown>, reload: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      await reload();
      setEdits((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !keys.includes(key))));
      toast("Đã lưu");
    } catch (e) { toast((e as Error).message); }
    finally { setBusy(false); }
  };
  const reloadChannels = () => reloadStatus(false);
  const configured = (staff.data || []).filter((s) => s.task || s.model).length;

  return (
    <Card className="mt-4">
      <h2 className="font-semibold">AI chạy ngầm</h2>
      <p className="mt-1 text-sm text-muted-foreground">Những cài đặt AI tự dùng khi viết bài và làm việc được giao.</p>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        {schedule?.enabled ? (
          <>
            <span>
              Tự lên lịch bài: <b>đang bật</b> · {schedule.perDay} bài/ngày lúc {schedule.hours} · trước {schedule.days} ngày · {schedule.autoApprove ? "tự đăng, không chờ duyệt" : "chờ chủ duyệt"}
              {schedule.topic && <> · chủ đề: {schedule.topic}</>}
            </span>
            <Button variant="outline" disabled={busy} onClick={() => save([], () => api.backgroundAi.saveSchedule({ ...schedule, enabled: false }), reloadChannels)}>Tắt lịch</Button>
          </>
        ) : <span>Tự lên lịch bài: đang tắt.</span>}
      </div>

      {channels.map((channel) => {
        const key = "channel:" + channel.code, value = edits[key] ?? channel.prompt ?? "";
        return (
          <div key={channel.code}>
            <Field label={`Giọng viết riêng của ${channel.name} (${channel.kind})`}>
              <Textarea className="min-h-16" maxLength={4000} value={value} onChange={(e) => edit(key, e.target.value)} />
            </Field>
            {key in edits && <Button className="mt-2" disabled={busy} onClick={() => save([key], () => api.backgroundAi.saveChannelPrompt(channel.code, value), reloadChannels)}>Lưu giọng kênh</Button>}
          </div>
        );
      })}

      {staff.error && <p role="alert" className="mt-3 text-sm text-destructive">Không đọc được nhân viên AI: {staff.error} <button className="underline" onClick={staff.reload}>Thử lại</button></p>}
      {staff.data && (
        <details className="mt-3">
          <summary className="cursor-pointer text-[13px] text-muted-foreground">Việc riêng của nhân viên AI ({configured ? `${configured} người đã đặt` : "chưa ai đặt"})</summary>
          {staff.data.map((person) => {
            const taskKey = "task:" + person.id, modelKey = "model:" + person.id;
            const task = edits[taskKey] ?? person.task, model = edits[modelKey] ?? person.model;
            const known = !model || models.some(([value]) => value === model);
            return (
              <div key={person.id}>
                <Field label={`${person.name}: việc riêng`}>
                  <Textarea className="min-h-16" maxLength={2000} value={task} onChange={(e) => edit(taskKey, e.target.value)} />
                </Field>
                <Field label={`${person.name}: model`}>
                  <Select value={model} onChange={(e) => edit(modelKey, e.target.value)}>
                    <option value="">Theo model chung</option>
                    {!known && <option value={model}>{model}</option>}
                    {models.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </Select>
                </Field>
                {(taskKey in edits || modelKey in edits) && <Button className="mt-2" disabled={busy} onClick={() => save([taskKey, modelKey], () => api.backgroundAi.saveStaff({ id: person.id, task, model }), staff.reload)}>Lưu cho {person.name}</Button>}
              </div>
            );
          })}
        </details>
      )}
    </Card>
  );
}
