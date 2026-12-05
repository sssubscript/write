import { useEffect, useRef, useState } from "react";
import type { Analytics } from "../lib/analytics";
import type { WriteConfig } from "../lib/config";
import { downloadBlob } from "../lib/download";
import { exportFilename } from "../lib/export_filename";
import { parseFdx, type ScreenplayParagraph, serializeFdx } from "../lib/fdx";
import { feedbackRedirectUrl } from "../lib/feedback";
import { uploadForFeedback } from "../lib/feedback_upload";
import type { DeviceIdentity } from "../lib/identity";
import type { LocalProject, ProjectSnapshot } from "../lib/project";

type FeedbackStatus = "idle" | "uploading" | "error";

/** How long a Get Feedback upload may take before it is abandoned and reported as failed. */
export const FEEDBACK_UPLOAD_TIMEOUT_MS = 60_000;

// The script a Get Feedback upload belongs to, so its status and redirect never reach
// another script opened while it is in flight.
type FeedbackUpload = { projectId: string; status: FeedbackStatus };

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
  openImportedScript: (title: string, paragraphs: ScreenplayParagraph[]) => void;
}) {
  const { project, snapshot, analytics, projectId } = options;
  const [feedbackUpload, setFeedbackUpload] = useState<FeedbackUpload | null>(null);
  const feedbackAbort = useRef<AbortController | null>(null);
  const feedbackStatus: FeedbackStatus =
    feedbackUpload?.projectId === projectId ? feedbackUpload.status : "idle";

  // Switching scripts, or leaving the editor, cancels an upload still in flight.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the open script changes
  useEffect(() => () => feedbackAbort.current?.abort(), [projectId]);
  const [importError, setImportError] = useState<string | null>(null);

  // Import into a new script so the open draft, its notes, and its saved versions are kept.
  const importFile = async (file: File) => {
    if (!project) return;
    const paragraphs = parseFdx(await file.text());
    if (!paragraphs.length)
      throw new Error("The Final Draft file contains no screenplay paragraphs.");
    options.openImportedScript(importTitle(file), paragraphs);
  };

  const startImport = (file: File) => {
    setImportError(null);
    importFile(file).catch((error: unknown) => setImportError(importErrorMessage(error)));
  };

  const exportFile = () => {
    const blob = new Blob([serializeFdx(snapshot.paragraphs)], { type: "application/xml" });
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

  const getFeedback = async () => {
    if (feedbackStatus === "uploading") return;
    const controller = new AbortController();
    feedbackAbort.current = controller;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, FEEDBACK_UPLOAD_TIMEOUT_MS);
    setFeedbackUpload({ projectId, status: "uploading" });
    try {
      const redirectUrl = await uploadForFeedback(
        snapshot,
        options.identity?.idp.csrfToken || "",
        controller.signal,
      );
      if (controller.signal.aborted) throw new DOMException("Upload cancelled", "AbortError");
      analytics.track("feedback shared", { format: "fdx" });
      window.location.assign(
        feedbackRedirectUrl(redirectUrl, options.config.homepage, window.location.origin),
      );
    } catch {
      // An upload cancelled by switching scripts ends quietly; a timeout is a failure.
      const cancelled = controller.signal.aborted && !timedOut;
      setFeedbackUpload((current) =>
        current?.projectId === projectId
          ? { projectId, status: cancelled ? "idle" : "error" }
          : current,
      );
    } finally {
      clearTimeout(timeout);
      if (feedbackAbort.current === controller) feedbackAbort.current = null;
    }
  };

  return { feedbackStatus, importError, startImport, exportFile, exportArchive, getFeedback };
}
