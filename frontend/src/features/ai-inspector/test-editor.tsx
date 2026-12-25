import { useState, type FormEvent } from "react";
import { ASSERTION_TYPES, type Assertion, type AssertionType, type TestCase } from "@shared/ai-inspector";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox, Field, Input, Select, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { inspectorApi } from "./api";
import { DraftForm } from "./draft-form";
import { Failure } from "./parts";
import { parseList } from "./playground-draft";

export const ASSERTION_LABELS: Record<AssertionType, string> = {
  contains: "Có chứa", not_contains: "Không chứa", exact: "Khớp chính xác", json_valid: "JSON hợp lệ", required_field: "Có trường", forbidden_field: "Không có trường",
  expected_tool: "Gọi công cụ", no_tool: "Không gọi công cụ nào", forbidden_tool: "Không gọi công cụ", max_tokens: "Số token tối đa",
  segment_included: "Có đoạn prompt", segment_excluded: "Không có đoạn prompt", no_unresolved_variables: "Không còn biến chưa thay", no_duplicate_message: "Không lặp tin",
};

export function TestEditor({ initial, onDone, onCancel }: { initial: TestCase | Omit<TestCase, "id">; onDone: () => void; onCancel: () => void }) {
  const [test, setTest] = useState(initial);
  const [tags, setTags] = useState(initial.tags.join(", "));
  const [tools, setTools] = useState(initial.mockToolCalls.join(", "));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (patch: Partial<TestCase>) => setTest({ ...test, ...patch });
  const assertion = (at: number, patch: Partial<Assertion>) => set({ assertions: test.assertions.map((a, i) => i === at ? { ...a, ...patch } : a) });

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const next = { ...test, name: test.name.trim(), tags: parseList(tags), mockToolCalls: parseList(tools) };
    try {
      await ("id" in next ? inspectorApi.updateTest(next) : inspectorApi.createTest(next));
      toast("Đã lưu test case");
      onDone();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };

  return (
    <Card>
      <h2 className="text-[13px] font-semibold">{"id" in test ? "Sửa test case" : "Tạo test case"}</h2>
      <p className="text-[12px] text-muted-foreground">Chỉ dùng dữ liệu giả, không dán tin nhắn hay thông tin khách thật.</p>
      <form className="max-w-3xl" onSubmit={(e) => void save(e)}>
        <Field label="Tên"><Input required autoFocus maxLength={200} value={test.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Mô tả"><Textarea className="min-h-[60px]" value={test.description} onChange={(e) => set({ description: e.target.value })} /></Field>
        <Field label="Hành vi mong đợi"><Textarea className="min-h-[60px]" value={test.expectedBehavior} onChange={(e) => set({ expectedBehavior: e.target.value })} /></Field>
        <Field label="Nhãn (cách nhau bằng dấu phẩy)"><Input value={tags} onChange={(e) => setTags(e.target.value)} /></Field>

        <fieldset className="mt-4 rounded-lg border px-3 pb-3 pt-1">
          <legend className="px-1 text-[13px] font-semibold">Điều kiện kiểm ({test.assertions.length})</legend>
          {test.assertions.map((a, i) => (
            <div key={i} className="mt-2 flex flex-wrap gap-2">
              <Select className="w-auto max-w-full" aria-label={`Loại điều kiện ${i + 1}`} value={a.type} onChange={(e) => assertion(i, { type: e.target.value as AssertionType })}>
                {ASSERTION_TYPES.map((type) => <option key={type} value={type}>{ASSERTION_LABELS[type]} ({type})</option>)}
              </Select>
              <Select className="w-auto" aria-label={`Đối tượng kiểm ${i + 1}`} value={a.target} onChange={(e) => assertion(i, { target: e.target.value === "response" ? "response" : "prompt" })}>
                <option value="prompt">Prompt</option><option value="response">Phản hồi</option>
              </Select>
              <Input className="min-w-[140px] flex-1" aria-label={`Giá trị điều kiện ${i + 1}`} value={a.value} onChange={(e) => assertion(i, { value: e.target.value })} />
              <Button size="sm" variant="ghost" aria-label={`Xoá điều kiện ${i + 1}`} onClick={() => set({ assertions: test.assertions.filter((_, at) => at !== i) })}>Xoá</Button>
            </div>
          ))}
          <Button className="mt-2" size="sm" onClick={() => set({ assertions: [...test.assertions, { type: "contains", target: "prompt", value: "" }] })}>Thêm điều kiện</Button>
        </fieldset>

        <Checkbox className="mt-3" checked={test.mockResponse !== null} onChange={(e) => set({ mockResponse: e.target.checked ? "" : null })}>Có phản hồi giả (để kiểm phần phản hồi ở chế độ mock)</Checkbox>
        {test.mockResponse !== null && <Field label="Phản hồi giả"><Textarea value={test.mockResponse} onChange={(e) => set({ mockResponse: e.target.value })} /></Field>}
        <Field label="Công cụ giả được gọi (cách nhau bằng dấu phẩy)"><Input value={tools} onChange={(e) => setTools(e.target.value)} /></Field>

        <h3 className="mt-5 mb-2 text-[13px] font-semibold">Đầu vào ({test.input.scope})</h3>
        <p className="mb-2 text-[12px] text-muted-foreground">Để trống “Prompt / persona” = chạy bằng nội dung đang chạy thật; chọn phiên bản khi chạy thì phiên bản thắng.</p>
        <DraftForm draft={test.input} onChange={(input) => set({ input })} />

        {error && <Failure message={error} />}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="submit" variant="default" disabled={busy}>{busy ? "Đang lưu…" : "Lưu test case"}</Button>
          <Button onClick={onCancel}>Huỷ</Button>
        </div>
      </form>
    </Card>
  );
}
