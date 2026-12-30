import { useState } from "react";
import type { Analytics } from "../lib/analytics";
import type { WriteConfig } from "../lib/config";
import { downloadBlob } from "../lib/download";
import { exportFilename } from "../lib/export_filename";
import {
  decodeFdx,
  type FdxExportNote,
  type FdxNote,
  parseFdxScript,
  type ScreenplayParagraph,
  serializeFdx,
} from "../lib/fdx";
import type { DeviceIdentity } from "../lib/identity";
import {
  type AnnotationEntry,
  anchoredAnnotation,
  type LocalProject,
  type ProjectSnapshot,
} from "../lib/project";
import { useFeedbackUpload } from "./useFeedbackUpload";

const importTitle = (file: File) =>
  file.name.replace(/\.fdx$/i, "").trim() || "Untitled screenplay";

/**
 * Write notes as Final Draft script notes (#457). A replacement is part of the note's text, since
 * Final Draft notes have no field for it; a highlight or strike with no text has nothing to say.
 */
const scriptNotes = (annotations: AnnotationEntry[]): FdxExportNote[] =>
  annotations.map(anchoredAnnotation).map((note) => ({
    paragraphId: note.paragraphId,
    start: note.start,
    end: note.end,
    body: [
      note.body.trim(),
      note.kind === "replace" ? `Replace with: ${note.replacement ?? ""}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  }));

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
  openImportedScript: (title: string, paragraphs: ScreenplayParagraph[], notes: FdxNote[]) => void;
}) {
  const { project, snapshot, analytics } = options;
  const feedback = useFeedbackUpload(options);
  const [importError, setImportError] = useState<string | null>(null);

  // Import into a new script so the open draft, its notes, and its saved versions are kept.
  const importFile = async (file: File) => {
    if (!project) return;
    const { paragraphs, notes } = parseFdxScript(decodeFdx(await file.arrayBuffer()));
    if (!paragraphs.length)
      throw new Error("The Final Draft file contains no screenplay paragraphs.");
    options.openImportedScript(importTitle(file), paragraphs, notes);
  };

  const startImport = (file: File) => {
    setImportError(null);
    importFile(file).catch((error: unknown) => setImportError(importErrorMessage(error)));
  };

  const exportFile = () => {
    const blob = new Blob([serializeFdx(snapshot.paragraphs, scriptNotes(snapshot.annotations))], {
      type: "application/xml",
    });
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
