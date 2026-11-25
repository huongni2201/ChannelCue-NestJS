import type { Dispatch, SetStateAction } from "react";
import { rel, type EditDraft } from "./api";
import { Icon } from "./components/icons";
import { Card, LinkButton, SectionHeader } from "./components/ui";
import { ResultList } from "./results";

interface Props {
  draft: EditDraft;
  setDraft: Dispatch<SetStateAction<EditDraft>>;
  folder: string;
  reloadResults: number;
  onSelectExportedVideo: (fileName: string) => void;
}

export function EditVideo({ draft, folder, reloadResults, onSelectExportedVideo }: Props) {
  const selectedFile = draft.localOutputFile || "";
  return (
    <div className="pageStack">
      {selectedFile && (
        <Card>
          <SectionHeader
            title={`Xem lại video đã xuất (${selectedFile})`}
            description="Video được dựng cục bộ trên máy từ tab Tạo video."
            actions={
              <LinkButton variant="default" size="sm" href={rel(`/files/${selectedFile}`)} download={selectedFile}>
                <Icon name="download" size={14} />
                Tải MP4
              </LinkButton>
            }
          />
          <div className="previewStage ratio916" style={{ maxWidth: 360 }}>
            <video key={selectedFile} src={rel(`/files/${selectedFile}`)} controls playsInline />
          </div>
        </Card>
      )}
      <ResultList folder={folder} reload={reloadResults} onEditExported={onSelectExportedVideo} />
    </div>
  );
}
