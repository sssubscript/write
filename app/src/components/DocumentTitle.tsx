import { DocumentTextIcon } from "@heroicons/react/24/outline";
import * as Tooltip from "@radix-ui/react-tooltip";
import { useEffect, useRef, useState } from "react";
import { subscriptMark, subscriptWordmark } from "../assets/subscript-logo";
import type { LocalProject, ProjectSnapshot } from "../lib/project";

export function Wordmark({ homepage }: { homepage: string }) {
  return (
    <a className="wordmark" href={homepage} aria-label="Subscript Write home">
      <span className="wordmark-mark" dangerouslySetInnerHTML={{ __html: subscriptMark }} />
      <span className="wordmark-logo" dangerouslySetInnerHTML={{ __html: subscriptWordmark }} />
      <span className="wordmark-product">Write</span>
    </a>
  );
}

function TitleInput({ project, title }: { project: LocalProject | null; title: string }) {
  const [titleDraft, setTitleDraft] = useState("");
  // Set by Escape so the blur it triggers discards the draft instead of saving it.
  const cancelEdit = useRef(false);
  // Set once the writer types, so a collaborator's rename can't replace the title mid-edit (#373).
  const editing = useRef(false);

  useEffect(() => {
    if (!editing.current) setTitleDraft(title);
  }, [title]);

  // A reload or tab close doesn't blur the input, so save a title still being typed when the
  // page is hidden or unloaded (#374). The input keeps focus; a later blur saves again.
  const pending = useRef({ project, title, titleDraft });
  pending.current = { project, title, titleDraft };
  useEffect(() => {
    const commitPending = () => {
      const { project, title, titleDraft } = pending.current;
      if (!project || !editing.current || titleDraft === title) return;
      project.updateTitle(titleDraft);
    };
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") commitPending();
    };
    window.addEventListener("pagehide", commitPending);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("pagehide", commitPending);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  const handleKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") event.currentTarget.blur();
    if (event.key === "Escape") {
      cancelEdit.current = true;
      editing.current = false;
      setTitleDraft(title);
      event.currentTarget.blur();
    }
  };

  const handleBlur = () => {
    const cancelled = cancelEdit.current;
    const edited = editing.current;
    cancelEdit.current = false;
    editing.current = false;
    // Show the saved title even when normalising leaves it unchanged, so the effect never reruns.
    // Without an edit, show the latest title so blurring never re-saves a stale one over a rename.
    setTitleDraft(cancelled || !edited || !project ? title : project.updateTitle(titleDraft));
  };

  return (
    <input
      className="document-title__input"
      aria-label="Screenplay title"
      value={titleDraft}
      placeholder="Untitled screenplay"
      onChange={(event) => {
        cancelEdit.current = false;
        editing.current = true;
        setTitleDraft(event.currentTarget.value);
      }}
      onBlur={handleBlur}
      onKeyDown={handleKey}
    />
  );
}

export function DocumentTitle({
  project,
  snapshot,
  portalRoot,
  onOpenDetails,
}: {
  project: LocalProject | null;
  snapshot: Pick<ProjectSnapshot, "title" | "genres" | "logline">;
  portalRoot: HTMLElement | null;
  onOpenDetails: () => void;
}) {
  return (
    <div className="document-title">
      <div className="document-title__heading">
        <TitleInput project={project} title={snapshot.title} />
        {snapshot.genres.map((genre) => (
          <button
            className="document-genre"
            type="button"
            key={genre}
            onClick={onOpenDetails}
            aria-label={`Edit ${genre} screenplay details`}
          >
            {genre}
          </button>
        ))}
        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              className="document-details-button"
              type="button"
              onClick={onOpenDetails}
              aria-label="Edit screenplay details"
            >
              <DocumentTextIcon aria-hidden="true" />
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal container={portalRoot}>
            <Tooltip.Content className="tooltip" sideOffset={7}>
              Details
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
        {snapshot.logline && (
          <button className="document-logline" type="button" onClick={onOpenDetails}>
            {snapshot.logline}
          </button>
        )}
      </div>
    </div>
  );
}
