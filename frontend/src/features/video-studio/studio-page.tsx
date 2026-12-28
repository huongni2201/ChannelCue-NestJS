import { useEffect, useState } from "react";
import type { VideoCapability } from "@shared/video-jobs";
import { AiVideo } from "./ai-video";
import {
  call, PLATFORM_NAMES, randomHex,
  type CreateDraft, type EditDraft, type Job, type Machine, type ReportBrief,
  type ResearchState, type StudioTab,
} from "./api";
import { Icon, type IconName } from "./components/icons";
import { cn } from "./components/ui";
import { Research } from "./research";
import { CreateVideo } from "./create-video";
import { DRAFT_KEY, restoreDraft, serializeDraft } from "./draft-storage";
import { EditVideo } from "./edit-video";
import { VideoLabTab } from "@/features/lab/video";
import { useJob, type Watched } from "./use-job";
import "./style.css";

const TABS: { id: StudioTab; label: string; icon: IconName }[] = [
  { id: "research", label: "Nghiên cứu thị trường", icon: "search" },
  { id: "create", label: "Tạo video", icon: "film" },
  { id: "ai", label: "Tạo bằng AI", icon: "film" },
  { id: "edit", label: "Thư viện video", icon: "sliders" },
  { id: "lab", label: "Video Lab", icon: "scissors" },
];

function initialResearch(): ResearchState {
  return {
    form: { keywords: "", region: "", competitors: "", brand: "", direction: "top", documents: "", frame: 90, duration: "all", platform: Object.keys(PLATFORM_NAMES) },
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
    voiceover: false,
    scriptHook: "",
    scriptBody: "",
    scriptCta: "",
    storyboardSheets: [{ sheetIndex: 0, status: "idle" }],
    scenes: [],
    selectedSceneId: "",
    linkDraft: {
      url: "",
      mode: "automatic",
      style: "remake",
      lifestyleScenes: "pexels",
      voice: "",
      secondVoice: "",
      previewFile: "",
      previewUrl: "",
    },
    exportedFile: "",
  };
}

/** localStorage có thể bị chặn hoặc đầy: khi đó chỉ mất khả năng khôi phục, trang vẫn dùng được. */
function loadCreateDraft(): CreateDraft {
  try { return restoreDraft(localStorage.getItem(DRAFT_KEY), initialCreateDraft()); }
  catch { return initialCreateDraft(); }
}

function initialEditDraft(): EditDraft {
  return {
    url: "",
    localOutputFile: "",
    industry: "",
    mode: "automatic",
    voice: "",
    secondVoice: "",
    contentAngle: "",
    autoBlur: true,
    dub: {
      language: "", speed: 1, originalVoice: 0, music: 35, subtitleStyle: "default",
      position: 75, hasText: 18, room: 1, videoSpeed: 1, showSubtitles: true, flipHorizontal: false, removeMetadata: true,
    },
    frames: [],
    preview: null,
  };
}

/** Dựng video: một tab của dashboard (page-host giữ nó mounted nên bản nháp và tiến trình không mất khi đổi tab). */
export function StudioPage() {
  const [tab, setTab] = useState<StudioTab>("research");
  const [machine, setMachine] = useState<Machine | "error" | null>(null);
  // null = máy chủ chưa bật điều phối video AI: ẩn tab.
  const [aiProviders, setAiProviders] = useState<VideoCapability[] | null>(null);
  const [reloadResults, setReloadResults] = useState(0);

  const [research, setResearch] = useState<ResearchState>(initialResearch);
  const [createDraft, setCreateDraft] = useState<CreateDraft>(loadCreateDraft);
  // Đổi số này để dựng lại trang tạo video (bỏ mọi trạng thái của dự án cũ).
  const [createSession, setCreateSession] = useState(0);
  useEffect(() => {
    try { localStorage.setItem(DRAFT_KEY, serializeDraft(createDraft)); } catch { /* xem loadCreateDraft */ }
  }, [createDraft]);
  const [editDraft, setEditDraft] = useState<EditDraft>(initialEditDraft);

  const [createWatched, setCreateWatched] = useState<Watched | null>(null);
  const [createFinished, setCreateFinished] = useState<Job | null>(null);
  const [createJobMessage, setCreateJobMessage] = useState<{ text: string; error?: boolean }>({ text: "" });

  useEffect(() => {
    const refreshMachine = () => {
      call<Machine>("machine").then(setMachine).catch(() => setMachine("error"));
      call<{ enabled: boolean; providers: VideoCapability[] }>("providers").then((r) => setAiProviders(r.enabled ? r.providers : null)).catch(() => {});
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

  const navigateTab = setTab;

  const createLog = useJob(createWatched, (job) => {
    setCreateFinished(job);
    setReloadResults((n) => n + 1);
    const projectId = createWatched?.projectId;
    if (projectId !== createDraft.projectId) {
      setCreateJobMessage(job.status === "completed"
        ? { text: "Video của dự án trước đã xuất xong, xem trong Thư viện video." }
        : { text: `Dự án trước: ${job.error || "Xuất video đã dừng"}`, error: true });
    } else if (job.status === "completed" && job.file) {
      setCreateDraft((d) => d.projectId === projectId ? { ...d, exportedFile: job.file! } : d);
      setCreateJobMessage(job.warning?.length
        ? { text: `Video đã xuất nhưng thiếu giọng đọc: ${job.warning.join("; ")}. Hãy xem lại trước khi đăng.`, error: true }
        : { text: "Xuất video hoàn tất. Bạn có thể tải MP4 hoặc xem trong Thư viện video." });
    } else {
      setCreateJobMessage({ text: job.error || "Xuất video đã dừng", error: true });
    }
  });

  const machineObj = typeof machine === "object" && machine ? machine : null;
  const browserAi = machineObj?.browserAI;
  const status = machine === "error"
    ? { text: "Mất kết nối cầu nối Video Studio", tone: "error" as const }
    : machine === null
      ? { text: "Đang kết nối cầu nối…", tone: "ok" as const }
      : browserAi?.ready
        ? {
          text: `AI: ${browserAi.providerLabel || browserAi.provider}${browserAi.accountLabel ? ` (${browserAi.accountLabel})` : ""}`,
          tone: "ok" as const,
        }
        : {
          text: `Chưa cấu hình AI${browserAi?.problem ? ` (${browserAi.problem})` : ""}`,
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

  const handleNewProject = () => {
    setCreateDraft(initialCreateDraft());
    setCreateWatched(null);
    setCreateFinished(null);
    setCreateJobMessage({ text: "" });
    setCreateSession((n) => n + 1);
  };

  const handleOpenExportedInEdit = (exportedPath: string, topic: string) => {
    const fileName = exportedPath.split("/").pop() || "";
    setEditDraft((d) => ({
      ...d,
      url: "",
      localOutputFile: fileName,
      industry: topic || d.industry,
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
          <div className="studioNavRow">
            <nav className="studioTabs" aria-label="Điều hướng Video Studio">
              {TABS.filter((item) => item.id !== "ai" || aiProviders).map((item) => {
                const active = tab === item.id;
                const hasActivity = item.id === "create" && !!createWatched && !createFinished;
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    className="studioTab"
                    aria-current={active ? "page" : undefined}
                    onClick={(e) => { e.preventDefault(); navigateTab(item.id); }}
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
            browserAi={machineObj?.browserAI}
            onCreateFromReport={handleCreateFromReport}
            onOpenLibrary={() => navigateTab("edit")}
          />
        )}

        {/* Giữ mounted: yêu cầu AI đang chờ, hàng hook và nhạc nền không mất khi đổi tab. */}
        <div hidden={tab !== "create"}>
          <CreateVideo
            key={createSession}
            draft={createDraft}
            setDraft={setCreateDraft}
            capabilities={machineObj?.capabilities}
            scriptBrowserAi={machineObj?.browserAI}
            imageBrowserAi={machineObj?.browserImageAI}
            videoBrowserAi={machineObj?.browserVideoAI}
            watched={createWatched}
            finished={createFinished}
            jobLog={createWatched ? createLog : ""}
            jobMessage={createJobMessage}
            onStartJob={(job, msg) => {
              setCreateWatched(job);
              setCreateFinished(null);
              setCreateJobMessage({ text: msg });
              setReloadResults((n) => n + 1);
            }}
            onJobError={(msg) => setCreateJobMessage({ text: msg, error: true })}
            onOpenInEdit={handleOpenExportedInEdit}
            onNewProject={handleNewProject}
          />
        </div>

        {/* Giữ mounted để đổi tab không mất nội dung đang nhập. */}
        {aiProviders && <div hidden={tab !== "ai"}><AiVideo providers={aiProviders} /></div>}

        {tab === "edit" && (
          <EditVideo
            draft={editDraft}
            setDraft={setEditDraft}
            folder={machineObj?.folder || ""}
            reloadResults={reloadResults}
            onSelectExportedVideo={(fileName) => handleOpenExportedInEdit(`/files/${fileName}`, editDraft.industry)}
          />
        )}

        {tab === "lab" && <VideoLabTab />}
      </main>
    </div>
  );
}
