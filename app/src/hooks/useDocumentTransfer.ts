import { useState } from "react";
import type { Analytics } from "../lib/analytics";
import type { WriteConfig } from "../lib/config";
import { downloadBlob } from "../lib/download";
import { exportFilename } from "../lib/export_filename";
import {
  decodeFdx,
  type FdxNote,
  parseFdxDocument,
  type RevisionSets,
  type ScreenplayParagraph,
  serializeFdx,
} from "../lib/fdx";
import { scriptNotes } from "../lib/fdx_notes";
import type { TitlePageLine } from "../lib/fdx_title_page";
import type { DeviceIdentity } from "../lib/identity";
import type { LocalProject, ProjectSnapshot } from "../lib/project";
import { useFeedbackUpload } from "./useFeedbackUpload";

const importTitle = (file: File) =>
  file.name.replace(/\.fdx$/i, "").trim() || "Untitled screenplay";

const importErrorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "The file could not be imported.";

/** Final Draft import and export, signed-archive export, and the Get Feedback upload. */
export function useDocumentTransfer(options: {
  project: LocalProject | null;
  snapshot: ProjectSnapshot;
  projectId: string;
  identity: DeviceIdentity | null;
  config: WriteConfig;
  analytics: Analytics;
  openImportedScript: (
    title: string,
    paragraphs: ScreenplayParagraph[],
    titlePage: TitlePageLine[],
    notes: FdxNote[],
    revisions: RevisionSets | null,
  ) => void;
}) {
  const { project, snapshot, analytics } = options;
  const feedback = useFeedbackUpload(options);
  const [importError, setImportError] = useState<string | null>(null);

  // Import into a new script so the open draft, its notes, and its saved versions are kept.
  const importFile = async (file: File) => {
    if (!project) return;
    const { paragraphs, title, titlePage, notes, revisions } = parseFdxDocument(
      decodeFdx(await file.arrayBuffer()),
    );
    if (!paragraphs.length)
      throw new Error("The Final Draft file contains no screenplay paragraphs.");
    options.openImportedScript(title || importTitle(file), paragraphs, titlePage, notes, revisions);
  };

  const startImport = (file: File) => {
    setImportError(null);
    importFile(file).catch((error: unknown) => setImportError(importErrorMessage(error)));
  };

  const exportFile = () => {
    const blob = new Blob(
      [
        serializeFdx(
          snapshot.paragraphs,
          { title: snapshot.title, lines: snapshot.titlePage },
          scriptNotes(snapshot.annotations),
          snapshot.revisions,
        ),
      ],
      { type: "application/xml" },
    );
    downloadBlob(blob, exportFilename(snapshot.title, "fdx"));
    analytics.track("document exported", { format: "fdx" });
  };

  const exportArchive = async () => {
    if (!project) return;
    const blob = new Blob([JSON.stringify(await project.archive(), null, 2)], {
      type: "application/vnd.subscript.signed-draft+json",
    });
    downloadBlob(blob, exportFilename(snapshot.title, "subscript"));
    analytics.track("document exported", { format: "subscript" });
  };

  return {
    ...feedback,
    importError,
    startImport,
    exportFile,
    exportArchive,
  };
}
