import { exportFilename } from "./export_filename";
import { serializeFdx } from "./fdx";
import type { ProjectSnapshot } from "./project";

type FeedbackDocument = Pick<ProjectSnapshot, "title" | "logline" | "genres" | "paragraphs">;

const feedbackForm = (document: FeedbackDocument) => {
  const body = new FormData();
  body.append("title", document.title);
  body.append("logline", document.logline);
  for (const genre of document.genres) body.append("categories[]", genre);
  body.append(
    "file",
    new Blob([serializeFdx(document.paragraphs)], { type: "application/vnd.finaldraft" }),
    exportFilename(document.title, "fdx"),
  );
  return body;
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
  const result = (await response.json()) as { redirect_url?: string; error?: string };
  if (!response.ok || !result.redirect_url) throw new Error(result.error || "Upload failed");
  return result.redirect_url;
};
