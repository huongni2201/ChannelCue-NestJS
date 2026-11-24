import { useEffect, useState } from "react";
import { call, type Machine } from "./api";
import { Build, type BuildForm } from "./build";
import { ResultList } from "./results";
import { Research } from "./research";
import type { Watched } from "./use-job";

export function App() {
  const [machine, setMachine] = useState<Machine | "error" | null>(null);
  const [build, setBuildState] = useState<BuildForm>({ url: "", nganh: "", cheDo: "tu-dong", giong: "" });
  const [watched, setWatched] = useState<Watched | null>(null);
  const [reload, setReload] = useState(0);
  const setBuild = (patch: Partial<BuildForm>) => setBuildState((b) => ({ ...b, ...patch }));

  useEffect(() => { call<Machine>("machine").then(setMachine).catch(() => setMachine("error")); }, []);

  const status = machine === "error" ? { text: "Không gọi được cầu nối", error: true }
    : machine === null ? { text: "Đang kiểm cầu nối…" }
    : machine.nghienCuuTrucTiep ? { text: machine.coKhoa ? "Nghiên cứu qua TikHub và Gemini" : "Nghiên cứu qua TikHub và Gemini · cần khoá RevidAPI để dựng" }
    : machine.coKhoa ? { text: "Cầu nối đang chạy · đã có API key" }
    : { text: "Chưa có API key trên máy: chạy lại lệnh cài ở revidapi.com/dashboard", error: true };

  return (
    <>
      <header>
        <div><b>ChannelCue · Dựng video</b><p className={status.error ? "loi" : undefined}>{status.text}</p></div>
      </header>
      <main>
        <Research direct={typeof machine === "object" && !!machine?.nghienCuuTrucTiep} build={build} setBuild={setBuild} onJob={(job) => { setWatched(job); document.getElementById("url")?.scrollIntoView({ behavior: "smooth", block: "center" }); }} />
        <Build form={build} setForm={setBuild} watched={watched} onWatch={setWatched} onDone={() => setReload((n) => n + 1)} />
        <ResultList folder={typeof machine === "object" && machine ? machine.thuMuc : ""} reload={reload} />
      </main>
    </>
  );
}
