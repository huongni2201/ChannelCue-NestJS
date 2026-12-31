import { useCallback, useEffect, useState } from "react";
import { fieldKey } from "@/shared/lib/field";
import type { VideoCapability } from "@shared/video-jobs";
import { AiVideo } from "./ai-video";
import {
  call, PLATFORM_NAMES, randomHex,
  type CreateDraft, type EditDraft, type Machine, type ReportBrief,
  type ResearchState, type StudioTab,
} from "./api";
import { cn } from "./components/ui";
import { Research } from "./research";
import { CreateVideo } from "./create-video";
import { DRAFT_KEY, restoreDraft, serializeDraft } from "./draft-storage";
import { EditVideo } from "./edit-video";
import { defaultSheetsFor } from "./storyboard";
import { Voices } from "./voices";
import { VideoLabTab } from "@/features/lab/video";
import "./style.css";

const TABS: { id: StudioTab; label: string }[] = [
  { id: "research", label: "Nghiên cứu thị trường" },
  { id: "create", label: "Tạo video" },
  { id: "ai", label: "Tạo bằng AI" },
  { id: "voices", label: "Giọng đọc" },
  { id: "edit", label: "Thư viện video" },
  { id: "lab", label: "Video Lab" },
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
    topic: "",
    targetAudience: "",
    painPoints: "",
    contentAngle: "",
    existingScript: "",
    reportBrief: null,
    selectedPains: [],
    selectedAngles: [],
    assets: [],
    format: "9:16",
    resolution: 1080,
    productDuration: 30,
    longTargetDuration: 90,
    longSceneDuration: 6,
    targetDuration: 30,
    language: "vi",
    voiceId: "",
    voiceSpeed: 1.05,
    scriptHook: "",
    scriptBody: "",
    scriptCta: "",
    storyboardSheets: defaultSheetsFor(30),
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
  };
}

/** localStorage có thể bị chặn hoặc đầy: khi đó chỉ mất khả năng khôi phục, trang vẫn dùng được. */
function loadCreateDraft(key: string): CreateDraft {
  try { return restoreDraft(localStorage.getItem(key), initialCreateDraft()); }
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

  const [research, setResearch] = useState<ResearchState>(initialResearch);
  // Đổi lĩnh vực thì trang dựng lại, nên khoá nháp chốt một lần là đủ.
  const [draftKey] = useState(() => fieldKey(DRAFT_KEY));
  const [createDraft, setCreateDraft] = useState<CreateDraft>(() => loadCreateDraft(draftKey));
  // Đổi số này để dựng lại trang tạo video (bỏ mọi trạng thái của dự án cũ).
  const [createSession, setCreateSession] = useState(0);
  useEffect(() => {
    try { localStorage.setItem(draftKey, serializeDraft(createDraft)); } catch { /* xem loadCreateDraft */ }
  }, [createDraft, draftKey]);
  const [editDraft, setEditDraft] = useState<EditDraft>(initialEditDraft);

  const loadMachine = useCallback(() => { call<Machine>("machine").then(setMachine).catch(() => setMachine("error")); }, []);
  useEffect(() => {
    const refreshMachine = () => {
      loadMachine();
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
  }, [loadMachine]);

  const navigateTab = setTab;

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

  return (
    <div className="studioShell">
      <header className="studioHeader">
        <div className="studioHeaderInner">
          <div className="studioNavRow">
            <nav className="studioTabs" aria-label="Điều hướng Video Studio">
              {TABS.filter((item) => item.id !== "ai" || aiProviders).map((item) => {
                const active = tab === item.id;
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    className="studioTab"
                    aria-current={active ? "page" : undefined}
                    onClick={(e) => { e.preventDefault(); navigateTab(item.id); }}
                  >
                    {item.label}
                  </a>
                );
              })}
            </nav>

            <div className="studioNavRight">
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
            capabilities={machineObj?.capabilities}
            onCreateFromReport={handleCreateFromReport}
            onOpenLibrary={() => navigateTab("edit")}
          />
        )}

        {/* Giữ mounted: yêu cầu AI đang chờ không mất khi đổi tab. */}
        <div hidden={tab !== "create"}>
          <CreateVideo
            key={createSession}
            draft={createDraft}
            setDraft={setCreateDraft}
            capabilities={machineObj?.capabilities}
            scriptBrowserAi={machineObj?.browserAI}
            imageBrowserAi={machineObj?.browserImageAI}
            videoBrowserAi={machineObj?.browserVideoAI}
            onNewProject={handleNewProject}
          />
        </div>

        {/* Giữ mounted để đổi tab không mất nội dung đang nhập. */}
        {aiProviders && <div hidden={tab !== "ai"}><AiVideo providers={aiProviders} /></div>}

        {tab === "voices" && <Voices onChanged={loadMachine} />}

        {tab === "edit" && (
          <EditVideo
            draft={editDraft}
            setDraft={setEditDraft}
            folder={machineObj?.folder || ""}
            openProjectId={createDraft.projectId}
            onSelectExportedVideo={(fileName) => handleOpenExportedInEdit(`/files/${fileName}`, editDraft.industry)}
          />
        )}

        {tab === "lab" && <VideoLabTab />}
      </main>
    </div>
  );
}
