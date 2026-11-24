import { useCallback, useEffect, useState } from "react";
import { api } from "@/api/endpoints";
import { useApp } from "@/app-context";
import type { StaffCredential, StaffStats } from "@/lib/types";
import { formatDuration, staffName } from "@/lib/format";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox, Input, Select } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { PageShell } from "@/components/page-shell";
import { TagChip } from "@/components/tag-chip";

export function StaffPage() {
  const { status, staff, tags, reloadStatus } = useApp();
  const [newName, setNewName] = useState("");
  const [credential, setCredential] = useState<StaffCredential | null>(null);
  const [days, setDays] = useState("7");
  const [stats, setStats] = useState<StaffStats | null>(null);

  const loadStats = useCallback(() => { api.stats.get(days).then(setStats).catch(() => {}); }, [days]);
  useEffect(loadStats, [loadStats]);

  const run = async <T,>(action: () => Promise<T>, onDone?: (result: T) => void) => {
    try { const result = await action(); await reloadStatus(false); onDone?.(result); } catch (e) { toast((e as Error).message); }
  };
  const config = status.config;
  const addresses = status.staffUrls || [];

  return (
    <PageShell title="Nhân viên" description="Mỗi nhân viên có mật khẩu riêng, chỉ thấy Hộp thư: cuộc được giao cho mình và cuộc chưa giao ai. Không xem được khoá API, tài liệu hay cài đặt bot.">
      <Card className="mt-4">
        <Checkbox checked={!!config.autoAssign} onChange={(e) => run(() => api.staff.setAutoAssign(e.target.checked), () => toast(e.target.checked ? "Đã bật tự chia" : "Đã tắt tự chia"))}>Tự chia khách mới cho nhân viên đang ít việc nhất (24 giờ qua)</Checkbox>
        <p className="mt-1.5 text-[13px] text-muted-foreground">Tắt thì khách mới nằm ở "Chưa giao" — ai trả lời trước thì nhận cuộc đó.</p>
      </Card>
      <Card className="mt-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input className="w-auto flex-1" placeholder="Tên nhân viên, vd. Lan" aria-label="Tên nhân viên" maxLength={40} value={newName} onChange={(e) => setNewName(e.target.value)} />
          <Button variant="default" onClick={() => run(() => api.staff.add(newName), (created) => { setNewName(""); setCredential(created); })}>Thêm</Button>
        </div>
        {credential && <Alert variant="error">Mật khẩu của <b>{credential.name}</b>: <code className="select-all">{credential.password}</code> — chép gửi nhân viên ngay, trang này chỉ hiện một lần.</Alert>}
        <Table className="mt-2.5">
          <tbody>
            {staff.map((member) => (
              <tr key={member.id}>
                <Td>👤 {member.name}</Td>
                <Td className="whitespace-nowrap text-right">
                  <Button size="sm" onClick={() => run(() => api.staff.resetPassword(member.id), setCredential)}>Cấp mật khẩu mới</Button>{" "}
                  <Button size="sm" onClick={() => confirm(`Xoá ${staffName(staff, member.id)}? Cuộc của người này về "Chưa giao".`) && run(() => api.staff.remove(member.id), () => toast("Đã xoá"))}>Xoá</Button>
                </Td>
              </tr>
            ))}
            {!staff.length && <tr><Td className="text-[13px] text-muted-foreground">Chưa có nhân viên. Một mình chủ shop vẫn dùng bình thường.</Td></tr>}
          </tbody>
        </Table>
      </Card>
      <Card className="mt-3">
        <Checkbox checked={!!config.botSilentWhenAssigned} onChange={(e) => run(() => api.staff.setBotSilentWhenAssigned(e.target.checked), () => toast("Đã lưu"))}>Bot im ở cuộc đã giao nhân viên (chỉ trả lời cuộc chưa giao)</Checkbox>
      </Card>
      <Card className="mt-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><b>Thống kê</b>
          <Select className="w-auto" aria-label="Khoảng thời gian" value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="1">Hôm nay (24 giờ)</option><option value="7">7 ngày</option><option value="30">30 ngày</option>
          </Select>
        </div>
        {stats && (
          <div className="overflow-x-auto">
            <Table className="mt-2">
              <thead><tr><Th>Người trả lời</Th><Th className="tabular-nums">Tin gửi</Th><Th className="tabular-nums">Số khách</Th><Th className="tabular-nums">Trả lời TB</Th><Th className="tabular-nums">Xong/được giao</Th></tr></thead>
              <tbody>
                {[...stats.people].sort((a, b) => b.messages - a.messages).map((person) => {
                  const member = staff.find((candidate) => candidate.name === person.name);
                  const assigned = member && stats.byStaff[member.id];
                  return <tr key={person.name}><Td>👤 {person.name}</Td><Td className="tabular-nums">{person.messages}</Td><Td className="tabular-nums">{person.conversations}</Td><Td className="tabular-nums">{formatDuration(person.avgReplySeconds)}</Td><Td className="tabular-nums">{assigned ? assigned.resolved + "/" + assigned.conversations : "—"}</Td></tr>;
                })}
                {!stats.people.length && <tr><Td colSpan={5} className="text-[13px] text-muted-foreground">Chưa ai trả lời tay trong khoảng này.</Td></tr>}
              </tbody>
            </Table>
            <p className="mt-2 text-[13px] text-muted-foreground">Khách đang chờ người trả lời: <b>{stats.unanswered}</b> · Thẻ: {tags.length
              ? tags.map((tag) => <TagChip key={tag.id} tag={tag} className="mr-1">{tag.name}: {stats.tagCounts[tag.id] || 0}</TagChip>)
              : "chưa có"}</p>
            <p className="mt-1 text-xs text-muted-foreground">"Trả lời TB" = từ tin khách đầu tiên chưa ai trả lời tay tới tin của người đó.</p>
          </div>
        )}
      </Card>
      <Card className="mt-3">
        <b>Nhân viên mở ở đâu?</b>
        <ul className="mt-1.5 list-disc pl-[18px] text-[13px] text-muted-foreground">
          {addresses.length
            ? <>{addresses.map((address) => <li key={address}><code>{address}</code></li>)}<li>Điện thoại/máy nhân viên phải cùng mạng Wi-Fi với máy chạy bot (trừ địa chỉ https).</li></>
            : <li>Bot đang chỉ mở trên máy này. Nhân viên dùng chung máy này, hoặc gắn tên miền riêng ở mục Kết nối.</li>}
        </ul>
      </Card>
    </PageShell>
  );
}
