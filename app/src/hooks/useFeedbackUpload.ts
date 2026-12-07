import { useEffect, useRef, useState } from "react";
import type { Analytics } from "../lib/analytics";
import type { WriteConfig } from "../lib/config";
import { feedbackRedirectUrl } from "../lib/feedback";
import { FeedbackUploadError, uploadForFeedback } from "../lib/feedback_upload";
import type { DeviceIdentity } from "../lib/identity";
import type { ProjectSnapshot } from "../lib/project";

type FeedbackStatus = "idle" | "uploading" | "error";

/** Why the last Get Feedback upload failed, and where to sign in when that is the fix. */
export type FeedbackError = { message: string; signInUrl?: string };

/** How long a Get Feedback upload may take before it is abandoned and reported as failed. */
export const FEEDBACK_UPLOAD_TIMEOUT_MS = 60_000;

// The script a Get Feedback upload belongs to, so its status and redirect never reach
// another script opened while it is in flight.
type FeedbackUpload = {
  projectId: string;
  status: FeedbackStatus;
  error?: FeedbackError;
  /** The uploaded fields when the upload failed, so editing them clears the failure. */
  uploaded?: string;
};

const uploadedFields = (snapshot: ProjectSnapshot) =>
  JSON.stringify([
    snapshot.title,
    snapshot.logline,
    snapshot.genres,
    snapshot.paragraphs.map((paragraph) => [paragraph.type, paragraph.text]),
  ]);

const timeoutMessage = "Subscript took too long to answer. Try again.";
const networkMessage = "Could not reach Subscript. Check your connection and try again.";
const unverifiedMessage =
  "Subscript could not verify your account. Reload the page, then try Get Feedback again.";

/** The abort reason of an upload that ran out of time, as opposed to one that was cancelled. */
const uploadTimedOut = new DOMException("Upload timed out", "TimeoutError");

/** Describes a failed upload, offering the sign-in page when signing in is what it needs. */
const describeFailure = (
  error: unknown,
  timedOut: boolean,
  idp: DeviceIdentity["idp"] | undefined,
): FeedbackError => {
  if (timedOut) return { message: timeoutMessage };
  if (!(error instanceof FeedbackUploadError)) return { message: networkMessage };
  const signInUrl = idp?.signInUrl;
  const signedOutRejection =
    idp?.status === "signed-out" && error.status >= 400 && error.status < 500;
  if (signInUrl && (error.status === 401 || signedOutRejection))
    return { message: error.message, signInUrl };
  return { message: error.message };
};

type FeedbackOptions = {
  snapshot: ProjectSnapshot;
  projectId: string;
  identity: DeviceIdentity | null;
  config: WriteConfig;
  analytics: Analytics;
};

/** The upload if it still applies to the open script and, once failed, to its current text. */
const applicableUpload = (
  upload: FeedbackUpload | null,
  projectId: string,
  snapshot: ProjectSnapshot,
) => {
  if (upload?.projectId !== projectId) return null;
  // Editing the script, its title, or its details clears a failure message about the old text.
  const edited = upload.status === "error" && upload.uploaded !== uploadedFields(snapshot);
  return edited ? null : upload;
};

const failedUpload = (
  { projectId, snapshot }: FeedbackOptions,
  error: FeedbackError,
): FeedbackUpload => ({
  projectId,
  status: "error",
  error,
  uploaded: uploadedFields(snapshot),
});

/** The state an upload that threw ends in: quietly idle when cancelled, otherwise failed. */
const endedUpload = (
  options: FeedbackOptions,
  error: unknown,
  signal: AbortSignal,
): FeedbackUpload => {
  const timedOut = signal.reason === uploadTimedOut;
  if (signal.aborted && !timedOut) return { projectId: options.projectId, status: "idle" };
  return failedUpload(options, describeFailure(error, timedOut, options.identity?.idp));
};

/** Uploads the script and continues on Subscript, or returns the state the upload ended in. */
const attemptUpload = async (
  options: FeedbackOptions,
  csrfToken: string,
  controller: AbortController,
): Promise<FeedbackUpload | null> => {
  const { signal } = controller;
  const timeout = setTimeout(() => controller.abort(uploadTimedOut), FEEDBACK_UPLOAD_TIMEOUT_MS);
  try {
    const redirectUrl = await uploadForFeedback(options.snapshot, csrfToken, signal);
    signal.throwIfAborted();
    options.analytics.track("feedback shared", { format: "fdx" });
    window.location.assign(
      feedbackRedirectUrl(redirectUrl, options.config.homepage, window.location.origin),
    );
    return null;
  } catch (error: unknown) {
    return endedUpload(options, error, signal);
  } finally {
    clearTimeout(timeout);
  }
};

/** The Get Feedback upload of the open script, with its status and last failure. */
export function useFeedbackUpload(options: FeedbackOptions) {
  const { snapshot, projectId, identity } = options;
  const [upload, setUpload] = useState<FeedbackUpload | null>(null);
  const abort = useRef<AbortController | null>(null);
  const current = applicableUpload(upload, projectId, snapshot);
  const feedbackStatus: FeedbackStatus = current?.status ?? "idle";

  // Switching scripts, or leaving the editor, cancels an upload still in flight.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the open script changes
  useEffect(() => () => abort.current?.abort(), [projectId]);

  const getFeedback = async () => {
    if (feedbackStatus === "uploading") return;
    // Without the identity provider's CSRF token the upload can only be refused.
    const csrfToken = identity?.idp.csrfToken;
    if (!csrfToken) {
      setUpload(failedUpload(options, { message: identity?.idp.message || unverifiedMessage }));
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setUpload({ projectId, status: "uploading" });
    const ended = await attemptUpload(options, csrfToken, controller);
    if (ended) setUpload((latest) => (latest?.projectId === projectId ? ended : latest));
    if (abort.current === controller) abort.current = null;
  };

  return { feedbackStatus, feedbackError: current?.error ?? null, getFeedback };
}
