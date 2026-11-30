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

  useEffect(() => {
    setTitleDraft(title);
  }, [title]);

  const handleKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") event.currentTarget.blur();
    if (event.key === "Escape") {
      cancelEdit.current = true;
      setTitleDraft(title);
      event.currentTarget.blur();
    }
  };

  const handleBlur = () => {
    const cancelled = cancelEdit.current;
    cancelEdit.current = false;
    // Show the saved title even when normalising leaves it unchanged, so the effect never reruns.
    setTitleDraft(cancelled || !project ? title : project.updateTitle(titleDraft));
  };

  return (
    <input
      className="document-title__input"
      aria-label="Screenplay title"
      value={titleDraft}
      placeholder="Untitled screenplay"
      onChange={(event) => {
        cancelEdit.current = false;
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
