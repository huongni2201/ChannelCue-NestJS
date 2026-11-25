import { useEffect, useState } from "react";
import {
  call, PLATFORM_NAMES, randomHex, readTabFromLocation, tabHref,
  type CreateDraft, type EditDraft, type Job, type Machine, type ReportBrief,
  type ResearchState, type StudioTab,
} from "./api";
import { Icon, type IconName } from "./components/icons";
import { cn } from "./components/ui";
import { Research } from "./research";
import { CreateVideo } from "./create-video";
import { EditVideo } from "./edit-video";
import { useJob, type Watched } from "./use-job";
import channelCueMark from "../../../../../assets/brand/channelcue-mark.svg?inline";

const TABS: { id: StudioTab; label: string; icon: IconName }[] = [
  { id: "research", label: "Nghiên cứu thị trường", icon: "search" },
  { id: "create", label: "Tạo video", icon: "film" },
  { id: "edit", label: "Thư viện video", icon: "sliders" },
];

function detectEmbedded(): boolean {
  try {
    if (new URLSearchParams(window.location.search).has("embed")) return true;
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function initialResearch(): ResearchState {
  return {
    form: { tuKhoa: "", khuVuc: "", doiThu: "", thuongHieu: "", huong: "top", taiLieu: "", khung: 90, doDai: "all", nen: Object.keys(PLATFORM_NAMES) },
    result: null,
    message: { text: "" },
    autoLog: "",
  };
}

function initialCreateDraft(): CreateDraft {
  return {
    projectId: randomHex(16),
    createType: "product",
    step: 1,
    sourceMode: "idea",
    topic: "",
    targetAudience: "",
    painPoints: "",
    contentAngle: "",
    existingScript: "",
    reportBrief: null,
    selectedPains: [],
    selectedAngles: [],
    assets: [],
    logoAssetId: "",
    format: "9:16",
    productDuration: 30,
    longTargetDuration: 90,
    longSceneDuration: 6,
    targetDuration: 30,
    transitionStyle: "auto",
    language: "vi",
    voiceId: "",
    voiceSpeed: 1.05,
    musicVolume: 25,
    includeSubtitles: true,
    scriptHook: "",
    scriptBody: "",
    scriptCta: "",
    storyboardSheets: [{ sheetIndex: 0, status: "idle" }],
    scenes: [],
    selectedSceneId: "",
    linkDraft: {
      url: "",
      cheDo: "tu-dong",
      kieu: "lam-lai",
      canhDoiSong: "pexels",
      giong: "",
      giong2: "",
      previewFile: "",
      previewUrl: "",
    },
    exportedFile: "",
  };
}

function initialEditDraft(): EditDraft {
  return {
    url: "",
    localOutputFile: "",
    nganh: "",
    cheDo: "tu-dong",
    giong: "",
    giong2: "",
    gocNoiDung: "",
    autoBlur: true,
    dub: {
      ngonNgu: "", tocDo: 1, giongGoc: 0, nhac: 35, kieuPhuDe: "mac_dinh",
      viTri: 75, coChu: 18, phong: 1, tocDoVideo: 1, chenPhuDe: true, latNgang: false, xoaMetadata: true,
    },
    frames: [],
    preview: null,
  };
}

export function App() {
  const [embedded] = useState<boolean>(() => detectEmbedded());
  const [tab, setTab] = useState<StudioTab>(() => readTabFromLocation());
  const [machine, setMachine] = useState<Machine | "error" | null>(null);
  const [reloadResults, setReloadResults] = useState(0);

  const [research, setResearch] = useState<ResearchState>(initialResearch);
  const [createDraft, setCreateDraft] = useState<CreateDraft>(initialCreateDraft);
  const [editDraft, setEditDraft] = useState<EditDraft>(initialEditDraft);

  const [createWatched, setCreateWatched] = useState<Watched | null>(null);
  const [createFinished, setCreateFinished] = useState<Job | null>(null);
  const [createJobMessage, setCreateJobMessage] = useState<{ text: string; error?: boolean }>({ text: "" });

  useEffect(() => {
    const refreshMachine = () => {
      call<Machine>("machine").then(setMachine).catch(() => setMachine("error"));
    };
    refreshMachine();
    const onFocus = () => refreshMachine();
    const onVisibility = () => { if (document.visibilityState === "visible") refreshMachine(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    const onPop = () => setTab(readTabFromLocation());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    const activeTab = TABS.find((t) => t.id === tab);
    document.title = activeTab ? `${activeTab.label} · Video Studio` : "ChannelCue · Video Studio";
  }, [tab]);

  const navigateTab = (next: StudioTab) => {
    setTab(next);
    const href = tabHref(next);
    if (window.location.search !== href) {
      window.history.pushState({ tab: next }, "", href);
    }
  };

  const createLog = useJob(createWatched, (job) => {
    setCreateFinished(job);
    setReloadResults((n) => n + 1);
    if (job.trangThai === "xong" && job.tep) {
      setCreateDraft((d) => ({ ...d, exportedFile: job.tep! }));
      setCreateJobMessage({ text: "Xuất video hoàn tất. Bạn có thể tải MP4 hoặc xem trong Thư viện video." });
    } else {
      setCreateJobMessage({ text: job.loi || "Xuất video đã dừng", error: true });
    }
  });

  const machineObj = typeof machine === "object" && machine ? machine : null;
  const browserAi = machineObj?.aiTrinhDuyet;
  const status = machine === "error"
    ? { text: "Mất kết nối cầu nối Video Studio", tone: "error" as const }
    : machine === null
      ? { text: "Đang kết nối cầu nối…", tone: "ok" as const }
      : browserAi?.ready
        ? {
          text: `AI trình duyệt: ${browserAi.providerLabel || browserAi.provider}${browserAi.accountLabel ? ` (${browserAi.accountLabel})` : ""}`,
          tone: "ok" as const,
        }
        : {
          text: `Chưa cấu hình AI trình duyệt ở Cài đặt${browserAi?.problem ? ` (${browserAi.problem})` : ""}`,
          tone: "warn" as const,
        };

  const handleCreateFromReport = (brief: ReportBrief) => {
    setCreateDraft((d) => ({
      ...d,
      step: 1,
      sourceMode: "report",
      topic: brief.topic,
      targetAudience: brief.targetAudience,
      painPoints: brief.painPoints,
      contentAngle: brief.contentAngle,
      reportBrief: brief,
      selectedPains: brief.painOptions.slice(0, 3),
      selectedAngles: brief.angleOptions.slice(0, 3),
    }));
    navigateTab("create");
  };

  const handleOpenExportedInEdit = (exportedPath: string, topic: string) => {
    const fileName = exportedPath.split("/").pop() || "";
    setEditDraft((d) => ({
      ...d,
      url: "",
      localOutputFile: fileName,
      nganh: topic || d.nganh,
      preview: fileName ? { file: fileName, url: "", isOutput: true } : null,
      frames: [],
    }));
    navigateTab("edit");
  };

  const activeJobsCount = createWatched && !createFinished ? 1 : 0;

  return (
    <div className="studioShell">
      <header className="studioHeader">
        <div className="studioHeaderInner">
          {!embedded && (
            <div className="studioBrandBar">
              <div className="studioBrand">
                <img className="studioLogoMark" src={channelCueMark} alt="" />
                <div className="studioBrandText">
                  <h1 className="studioBrandTitle">ChannelCue · Video Studio</h1>
                  <p className="studioBrandSub">Nghiên cứu xu hướng, dựng storyboard &amp; xuất video cục bộ bằng Browser AI</p>
                </div>
              </div>
            </div>
          )}

          <div className="studioNavRow">
            <nav className="studioTabs" aria-label="Điều hướng Video Studio">
              {TABS.map((item) => {
                const active = tab === item.id;
                const hasActivity = item.id === "create" && !!createWatched && !createFinished;
                return (
                  <a
                    key={item.id}
                    href={tabHref(item.id)}
                    className="studioTab"
                    aria-current={active ? "page" : undefined}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      navigateTab(item.id);
                    }}
                  >
                    <Icon name={item.icon} size={15} />
                    <span>{item.label}</span>
                    {hasActivity && <span className="studioTabBadge">Đang chạy</span>}
                  </a>
                );
              })}
            </nav>

            <div className="studioNavRight">
              {activeJobsCount > 0 && (
                <button
                  type="button"
                  className="studioJobsPill"
                  onClick={() => navigateTab("create")}
                >
                  <span className="pulseDot" aria-hidden="true" />
                  {activeJobsCount} tiến trình đang chạy
                </button>
              )}
              <span
                className={cn(
                  "studioStatusPill",
                  status.tone === "warn" && "studioStatusPill--warn",
                  status.tone === "error" && "studioStatusPill--error",
                )}
                title={status.text}
              >
                <span className="studioStatusDot" aria-hidden="true" />
                <span className="studioStatusText">{status.text}</span>
              </span>
            </div>
          </div>
        </div>
      </header>

      <main className="studioMain">
        {tab === "research" && (
          <Research
            state={research}
            setState={setResearch}
            browserAi={machineObj?.aiTrinhDuyet}
            onCreateFromReport={handleCreateFromReport}
          />
        )}

        {tab === "create" && (
          <CreateVideo
            draft={createDraft}
            setDraft={setCreateDraft}
            capabilities={machineObj?.khaNang}
            scriptBrowserAi={machineObj?.aiTrinhDuyet}
            imageBrowserAi={machineObj?.aiAnhTrinhDuyet}
            videoBrowserAi={machineObj?.aiVideoTrinhDuyet}
            watched={createWatched}
            finished={createFinished}
            jobLog={createLog}
            jobMessage={createJobMessage}
            onStartJob={(job, msg) => {
              setCreateWatched(job);
              setCreateFinished(null);
              setCreateJobMessage({ text: msg });
              setReloadResults((n) => n + 1);
            }}
            onJobError={(msg) => setCreateJobMessage({ text: msg, error: true })}
            onOpenInEdit={handleOpenExportedInEdit}
          />
        )}

        {tab === "edit" && (
          <EditVideo
            draft={editDraft}
            setDraft={setEditDraft}
            folder={machineObj?.thuMuc || ""}
            reloadResults={reloadResults}
            onSelectExportedVideo={(fileName) => handleOpenExportedInEdit(`/files/${fileName}`, editDraft.nganh)}
          />
        )}
      </main>
    </div>
  );
}
