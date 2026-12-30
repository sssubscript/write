import { exportFilename } from "./export_filename";
import { serializeFdx } from "./fdx";
import type { ProjectSnapshot } from "./project";

type FeedbackDocument = Pick<
  ProjectSnapshot,
  "title" | "logline" | "genres" | "paragraphs" | "titlePage" | "revisions"
>;

/** A Get Feedback upload Subscript answered without a page to continue on. */
export class FeedbackUploadError extends Error {
  constructor(
    message: string,
    /** The HTTP status Subscript answered with. */
    readonly status: number,
  ) {
    super(message);
    this.name = "FeedbackUploadError";
  }
}

const feedbackForm = (document: FeedbackDocument) => {
  const body = new FormData();
  body.append("title", document.title);
  body.append("logline", document.logline);
  for (const genre of document.genres) body.append("categories[]", genre);
  body.append(
    "file",
    new Blob(
      [
        serializeFdx(
          document.paragraphs,
          { title: document.title, lines: document.titlePage },
          [],
          document.revisions,
        ),
      ],
      { type: "application/vnd.finaldraft" },
    ),
    exportFilename(document.title, "fdx"),
  );
  return body;
};

const readResult = async (response: Response) => {
  try {
    const result: unknown = await response.json();
    return result && typeof result === "object"
      ? (result as { redirect_url?: unknown; error?: unknown })
      : {};
  } catch {
    return {};
  }
};

const statusMessages = new Map([
  [401, "Sign in to Subscript to get feedback."],
  [403, "Subscript refused the upload. Reload the page and try again."],
  [413, "This script is too large to upload for feedback."],
]);

/** The message for a failed upload when Subscript did not send one of its own. */
const fallbackMessage = (status: number) => {
  const message = statusMessages.get(status);
  if (message) return message;
  if (status >= 500) return "Subscript could not take the upload right now. Try again in a moment.";
  if (status >= 400) return "Subscript could not accept this upload.";
  return "Subscript did not return a feedback page. Try again.";
};

/** Uploads the script for Subscript feedback and returns the page to continue on. */
export const uploadForFeedback = async (
  document: FeedbackDocument,
  csrfToken: string,
  signal?: AbortSignal,
) => {
  const response = await fetch("/write/feedback", {
    method: "POST",
    signal,
    credentials: "include",
    headers: { "X-CSRF-Token": csrfToken },
    body: feedbackForm(document),
  });
  const result = await readResult(response);
  if (response.ok && typeof result.redirect_url === "string" && result.redirect_url)
    return result.redirect_url;
  const error = typeof result.error === "string" ? result.error.trim() : "";
  throw new FeedbackUploadError(error || fallbackMessage(response.status), response.status);
};
