import { useCallback, useState } from "react";
import { get, api } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";
import { Card } from "@/shared/ui/card";
import { Button } from "@/shared/ui/button";
import { Input, Select } from "@/shared/ui/input";
import { Table, Td, Th } from "@/shared/ui/table";
import { toast } from "@/shared/ui/toast";

type Unit = "tokens" | "api_calls" | "browser_tasks";
interface Usage { source: string; provider: string; model: string; unit: Unit; quantity: number; events: number }
interface Rate { provider: string; model: string; unit: Unit; vnd: number }
export interface Report { rates?: Rate[]; dailyBudget: Record<Unit, number>; today: Record<Unit, number>; totals: Usage[]; daily: { day: string; unit: Unit; quantity: number }[]; agent: { today: { credits: number }; limits: { creditsPerDay: number } } }
const units: [Unit,string][] = [["tokens","Token được báo cáo"],["api_calls","Lượt gọi API"],["browser_tasks","Tác vụ AI trình duyệt"]];

export function AiUsageTab() {
  const [days, setDays] = useState("7");
  const [limit, setLimit] = useState<string | null>(null);
  const [rates, setRates] = useState<Rate[] | null>(null);
  const [rateSaving, setRateSaving] = useState(false);
  const [budget, setBudget] = useState<Record<Unit,string> | null>(null);
  const [budgetSaving, setBudgetSaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ at: "rates" | "budget" | "limit"; message: string } | null>(null);
  const errorAt = (at: "rates" | "budget" | "limit") => error?.at === at && <p role="alert" className="text-destructive">{error.message}</p>;
  const read = useCallback((signal: AbortSignal) => get<Report>("/api/ai-usage?days=" + days, signal), [days]);
  const { data, error: loadError, reload, loading } = useRemote(read, 30_000);
  const limitValue = limit ?? (data ? String(data.agent.limits.creditsPerDay) : "");
  const activeRates = rates ?? data?.rates ?? [];
  const pairs = [...new Map((data?.totals ?? []).map(row => [JSON.stringify([row.provider,row.model]), row])).values()];
  const estimate = data?.totals.reduce((acc, row) => {
    const rate = (data.rates ?? []).find(r => r.provider === row.provider && r.model === row.model && r.unit === row.unit);
    if (!rate) return acc;
    return acc + Number(row.quantity) * rate.vnd / (rate.unit === "tokens" ? 1000 : 1);
  },0);
  const saveRates = async () => {
    if (!rates || rateSaving) return;
    setRateSaving(true); setError(null);
    try { await api("PATCH", "/api/ai-usage/rates", rates); await reload(); setRates(null); toast("Đã lưu đơn giá"); }
    catch (cause) { setError({ at: "rates", message: (cause as Error).message }); } finally { setRateSaving(false); }
  };
  const saveBudget = async () => {
    if (!budget || budgetSaving) return;
    const values = Object.fromEntries(units.map(([key]) => [key, Number(budget[key])]));
    if (units.some(([key]) => !budget[key].trim() || !Number.isSafeInteger(values[key]) || values[key] < 0)) return setError({ at: "budget", message: "Ngưỡng phải là số nguyên không âm." });
    setBudgetSaving(true); setError(null);
    try { await api("PATCH", "/api/ai-usage/budget", values); await reload(); setBudget(null); toast("Đã lưu ngưỡng cảnh báo"); }
    catch (cause) { setError({ at: "budget", message: (cause as Error).message }); } finally { setBudgetSaving(false); }
  };
  const save = async () => {
    const number = Number(limitValue);
    if (!limitValue.trim() || !Number.isSafeInteger(number) || number < 0) return setError({ at: "limit", message: "Nhập giới hạn nguyên không âm." });
    setSaving(true); setError(null);
    try { await api("PATCH", "/api/agent", { limits: { creditsPerDay: number } }); await reload(); setLimit(null); toast("Đã lưu hạn mức"); }
    catch (cause) { setError({ at: "limit", message: (cause as Error).message }); } finally { setSaving(false); }
  };
  return <section className="grid gap-4">
    <div className="flex flex-wrap gap-3 justify-between items-center"><p className="text-sm text-muted-foreground">Theo dõi mức sử dụng được ghi nhận từ khi cập nhật. Các đơn vị có nguồn khác nhau và không phải số tiền trên hoá đơn.</p>
      <Select className="w-auto" aria-label="Khoảng thời gian" value={days} onChange={e => setDays(e.target.value)}><option value="1">24 giờ</option><option value="7">7 ngày</option><option value="30">30 ngày</option><option value="90">90 ngày</option></Select></div>
    {loading && <p role="status">Đang tải…</p>}
    {loadError && <Card role="alert">{loadError} <Button onClick={reload}>Thử lại</Button></Card>}
    <div className="grid gap-3 sm:grid-cols-3">{units.map(([unit,label]) => <Card key={unit}><p className="text-xs text-muted-foreground">{label}</p><b className="text-2xl">{data ? data.totals.filter(r => r.unit === unit).reduce((sum,r) => sum + Number(r.quantity),0).toLocaleString("vi-VN") : "—"}</b></Card>)}</div>
    {data && <>
      <Card className="grid gap-3"><h2 className="font-semibold">Chi phí ước tính theo đơn giá tự nhập</h2><p className="text-2xl font-semibold">{(data.rates ?? []).length ? (estimate ?? 0).toLocaleString("vi-VN", { maximumFractionDigits: 2 }) + " ₫" : "Chưa nhập đơn giá"}</p><p className="text-sm text-muted-foreground">Mỗi nhà cung cấp và model có một đơn vị tính. Chỉ tính các nguồn đã nhập giá, giá hiện tại áp dụng toàn bộ khoảng xem. Đơn giá token tính trên 1.000 token tổng, không phân biệt đầu vào và đầu ra.</p>
      {pairs.map(row => {
        const rate = activeRates.find(r => r.provider === row.provider && r.model === row.model);
        const setRate = (next: Rate | null) => setRates([...activeRates.filter(r => r.provider !== row.provider || r.model !== row.model), ...(next ? [next] : [])]);
        return <div className="grid gap-2 sm:grid-cols-3 items-center" key={JSON.stringify([row.provider,row.model])}><span className="text-sm">{row.provider} · {row.model || "Chung"}</span><Select aria-label={"Đơn vị tính " + row.provider + " " + row.model} value={rate?.unit ?? ""} onChange={e => setRate(e.target.value ? { provider:row.provider, model:row.model, unit:e.target.value as Unit, vnd:rate?.vnd ?? 0 } : null)}><option value="">Chưa tính</option>{units.filter(([u]) => data.totals.some(x => x.provider === row.provider && x.model === row.model && x.unit === u)).map(([u,label]) => <option key={u} value={u}>{label}</option>)}</Select><Input aria-label={"Đơn giá VND " + row.provider + " " + row.model} type="number" min={0} step="any" disabled={!rate || rateSaving} value={rate?.vnd ?? ""} onChange={e => { if(rate) setRate({...rate,vnd:Number(e.target.value)}); }} /></div>;
      })}
      {errorAt("rates")}<div><Button disabled={!rates || rateSaving} onClick={saveRates}>Lưu đơn giá</Button></div></Card>
      <Card className="grid gap-3"><h2 className="font-semibold">Ngưỡng cảnh báo hằng ngày</h2>
        <p className="text-xs text-muted-foreground">Đặt 0 để tắt cảnh báo. Hệ thống báo khi đạt ngưỡng, tác vụ đang chạy vẫn tiếp tục.</p>
        <div className="grid gap-2 sm:grid-cols-3">{units.map(([unit,label]) => {
          const values = budget ?? Object.fromEntries(units.map(([key]) => [key, String(data.dailyBudget[key] ?? 0)])) as Record<Unit,string>;
          const threshold = data.dailyBudget[unit], used = data.today[unit];
          return <div key={unit} className="grid gap-1"><label className="text-sm">{label}<Input type="number" min={0} step={1} value={values[unit]} disabled={budgetSaving} onChange={e => setBudget({...values, [unit]: e.target.value})} /></label>
            <p className={threshold > 0 && used >= threshold ? "text-destructive text-xs" : "text-xs text-muted-foreground"}>Hôm nay: {used} / {threshold || "Không giới hạn"}</p></div>;
        })}</div>
        {errorAt("budget")}<div><Button disabled={!budget || budgetSaving} onClick={saveBudget}>Lưu ngưỡng</Button></div>
      </Card>
      <Card className="grid gap-2"><h2 className="font-semibold">Hạn mức credit Trợ lý AI</h2><p className="text-sm">Hôm nay {data.agent.today.credits} / {data.agent.limits.creditsPerDay} credit theo bộ đếm Agent. Hạn mức này chỉ áp dụng các thao tác đã có kiểm soát quota của Agent.</p>
        <label className="text-sm">Credit mỗi ngày<Input type="number" min={0} step={1} value={limitValue} onChange={e => setLimit(e.target.value)} /></label>
        {errorAt("limit")}<div><Button disabled={saving} onClick={save}>Lưu hạn mức</Button></div>
      </Card>
      <Card><h2 className="font-semibold mb-3">Theo tính năng và nhà cung cấp</h2><div className="overflow-auto"><Table><thead><tr><Th>Tính năng</Th><Th>Nhà cung cấp</Th><Th>Model</Th><Th>Đơn vị</Th><Th>Số lượng</Th></tr></thead><tbody>{data.totals.map((r,i) => <tr key={i}><Td>{r.source}</Td><Td>{r.provider}</Td><Td>{r.model || "—"}</Td><Td>{units.find(([u]) => u === r.unit)?.[1]}</Td><Td>{Number(r.quantity).toLocaleString("vi-VN")}</Td></tr>)}</tbody></Table></div>{!data.totals.length && <p className="text-muted-foreground p-3">Chưa có số liệu trong khoảng này.</p>}</Card>
      <Card><h2 className="font-semibold mb-3">Theo ngày</h2><div className="overflow-auto"><Table><thead><tr><Th>Ngày</Th>{units.map(([u,label]) => <Th key={u}>{label}</Th>)}</tr></thead><tbody>{[...new Set(data.daily.map(r => r.day))].map(day => <tr key={day}><Td>{day}</Td>{units.map(([u]) => <Td key={u}>{data.daily.find(r => r.day === day && r.unit === u)?.quantity ?? 0}</Td>)}</tr>)}</tbody></Table></div></Card>
    </>}
  </section>;
}
