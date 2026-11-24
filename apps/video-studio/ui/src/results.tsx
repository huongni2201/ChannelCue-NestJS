import { useEffect, useState } from "react";
import { call, rel, type Results } from "./api";

/** Newest rendered videos. `reload` changes whenever a build finishes. */
export function ResultList({ folder, reload }: { folder: string; reload: number }) {
  const [items, setItems] = useState<Results["ds"]>([]);
  useEffect(() => { call<Results>("results").then((r) => setItems(r.ds)).catch(() => setItems([])); }, [reload]);
  return (
    <section className="khung">
      <h2>3. Video đã dựng</h2>
      {folder && <p className="phu">Lưu tại: {folder}</p>}
      <div className="luoi">
        {items.length ? items.map((item) => (
          <div key={item.tep}>
            <video src={rel(item.tep)} controls preload="metadata" playsInline />
            <a href={rel(item.tep)} target="_blank" rel="noopener">{new Date(item.luc).toLocaleString("vi-VN")}</a>
          </div>
        )) : <p className="phu">Chưa có video nào.</p>}
      </div>
    </section>
  );
}
