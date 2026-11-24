import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { api } from "@/api/endpoints";
import { useApp } from "@/app-context";
import type { CannedReply, CustomerTag } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Table, Td } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { PageShell } from "@/components/page-shell";

/** Editable row with a client-side key, so rows without ids can still be edited and removed. */
type Row<T> = T & { rowKey: number };
type RowsSetter<T> = Dispatch<SetStateAction<Row<T>[]>>;

const DEFAULT_TAG_COLOR = "#1c7ed6";

export function TagsTemplatesPage() {
  const { tags, templates, reloadStatus } = useApp();
  const nextKey = useRef(0);
  const withKeys = <T,>(items: T[]): Row<T>[] => items.map((item) => ({ ...item, rowKey: nextKey.current++ }));
  const [tagRows, setTagRows] = useState(() => withKeys<Partial<CustomerTag>>(tags));
  const [templateRows, setTemplateRows] = useState(() => withKeys<Partial<CannedReply>>(templates));

  const updateRow = <T,>(setRows: RowsSetter<T>, rowKey: number, patch: Partial<T>) =>
    setRows((rows) => rows.map((row) => (row.rowKey === rowKey ? { ...row, ...patch } : row)));
  const removeRow = <T,>(setRows: RowsSetter<T>, rowKey: number) => setRows((rows) => rows.filter((row) => row.rowKey !== rowKey));

  const save = async () => {
    try {
      await api.tagsAndTemplates.save({
        tags: tagRows.map(({ id, color, name, keywords }) => ({ id: id || "", color, name, keywords })),
        templates: templateRows.map(({ shortcut, text }) => ({ shortcut, text })),
      });
      const fresh = await reloadStatus(false);
      setTagRows(withKeys(fresh.tags || fresh.config.tags || []));
      setTemplateRows(withKeys(fresh.templates || fresh.config.templates || []));
      toast("Đã lưu thẻ và câu mẫu");
    } catch (e) { toast((e as Error).message); }
  };

  return (
    <PageShell title="Thẻ & câu mẫu" description={<>Thẻ để phân loại khách (một khách gắn nhiều thẻ, lọc theo thẻ ở Hộp thư). Ô từ khoá: khách nhắn có cụm đó (không cần dấu, cách nhau dấu phẩy) thì thẻ tự gắn. Câu mẫu: trong ô trả lời gõ <code>/</code> + tên tắt để chèn nhanh. Nhân viên dùng chung.</>}>
      <Card className="mt-4">
        <b>Thẻ khách</b>
        <Table className="mt-2"><tbody>
          {tagRows.map((row) => (
            <tr key={row.rowKey}>
              <Td className="w-[46px]"><Input type="color" className="h-8 w-[38px] p-0.5" aria-label="Màu thẻ" value={row.color || DEFAULT_TAG_COLOR} onChange={(e) => updateRow(setTagRows, row.rowKey, { color: e.target.value })} /></Td>
              <Td><Input placeholder="Tên thẻ, vd. Khách VIP" maxLength={30} aria-label="Tên thẻ" value={row.name || ""} onChange={(e) => updateRow(setTagRows, row.rowKey, { name: e.target.value })} /></Td>
              <Td><Input placeholder="Tự gắn khi khách nhắn: giá sỉ, đại lý" maxLength={300} aria-label="Từ khoá tự gắn thẻ" value={row.keywords || ""} onChange={(e) => updateRow(setTagRows, row.rowKey, { keywords: e.target.value })} /></Td>
              <Td className="w-[60px]"><Button size="sm" onClick={() => removeRow(setTagRows, row.rowKey)}>Xoá</Button></Td>
            </tr>
          ))}
        </tbody></Table>
        <div className="mt-3"><Button size="sm" onClick={() => setTagRows((rows) => [...rows, { rowKey: nextKey.current++, id: "", color: DEFAULT_TAG_COLOR }])}>+ Thêm thẻ</Button></div>
      </Card>
      <Card className="mt-3">
        <b>Câu trả lời mẫu</b>
        <Table className="mt-2"><tbody>
          {templateRows.map((row) => (
            <tr key={row.rowKey}>
              <Td className="w-[120px]"><Input placeholder="tên tắt" maxLength={20} aria-label="Tên tắt" value={row.shortcut || ""} onChange={(e) => updateRow(setTemplateRows, row.rowKey, { shortcut: e.target.value })} /></Td>
              <Td><Textarea className="min-h-11" aria-label="Nội dung câu mẫu" placeholder="Nội dung chèn vào ô trả lời" value={row.text || ""} onChange={(e) => updateRow(setTemplateRows, row.rowKey, { text: e.target.value })} /></Td>
              <Td className="w-[60px]"><Button size="sm" onClick={() => removeRow(setTemplateRows, row.rowKey)}>Xoá</Button></Td>
            </tr>
          ))}
        </tbody></Table>
        <div className="mt-3"><Button size="sm" onClick={() => setTemplateRows((rows) => [...rows, { rowKey: nextKey.current++ }])}>+ Thêm câu mẫu</Button></div>
      </Card>
      <div className="mt-3"><Button variant="default" onClick={save}>Lưu</Button></div>
    </PageShell>
  );
}
