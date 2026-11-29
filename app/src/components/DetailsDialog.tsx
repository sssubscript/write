import { useState } from "react";
import type { LocalProject } from "../lib/project";
import { DialogShell } from "./DialogShell";

const genres = [
  "Comedy",
  "Drama",
  "Horror",
  "Sci-Fi",
  "Action",
  "Adventure",
  "Thriller",
  "Fantasy",
  "Western",
] as const;

const maxGenres = 2;

const toggledGenres = (selected: string[], genre: string) => {
  if (selected.includes(genre)) return selected.filter((item) => item !== genre);
  if (selected.length === maxGenres) return selected;
  return [...selected, genre];
};

/** Opening the details dialog starts its drafts from the script's saved logline and genres. */
export function useDetailsDraft(details: { logline: string; genres: string[] }) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [loglineDraft, setLoglineDraft] = useState("");
  const [genreDraft, setGenreDraft] = useState<string[]>([]);
  const openDetails = () => {
    setLoglineDraft(details.logline);
    setGenreDraft(details.genres);
    setDetailsOpen(true);
  };
  return {
    detailsOpen,
    setDetailsOpen,
    openDetails,
    loglineDraft,
    setLoglineDraft,
    genreDraft,
    setGenreDraft,
  };
}

function GenreSelector({
  selected,
  onChange,
}: {
  selected: string[];
  onChange: (update: (selected: string[]) => string[]) => void;
}) {
  return (
    <div className="genre-selector" aria-label="Genres">
      {genres.map((genre) => {
        const isSelected = selected.includes(genre);
        return (
          <button
            className={isSelected ? "is-selected" : ""}
            type="button"
            key={genre}
            aria-pressed={isSelected}
            disabled={!isSelected && selected.length === maxGenres}
            onClick={() => onChange((current) => toggledGenres(current, genre))}
          >
            {genre}
          </button>
        );
      })}
    </div>
  );
}

export function DetailsDialog({
  project,
  portalRoot,
  draft,
}: {
  project: LocalProject | null;
  portalRoot: HTMLElement | null;
  draft: ReturnType<typeof useDetailsDraft>;
}) {
  const saveDetails = () => {
    project?.updateDetails(draft.loglineDraft, draft.genreDraft);
    draft.setDetailsOpen(false);
  };

  return (
    <DialogShell
      open={draft.detailsOpen}
      onOpenChange={draft.setDetailsOpen}
      portalRoot={portalRoot}
      className="dialog-content details-dialog"
      title="Screenplay details"
      description="Add the story at a glance. Choose up to two genres."
      actionLabel="Save details"
      onAction={saveDetails}
    >
      <div className="details-field-heading">
        <label className="field-label">Genres</label>
        <span>{draft.genreDraft.length}/2 selected</span>
      </div>
      <GenreSelector selected={draft.genreDraft} onChange={draft.setGenreDraft} />
      <label className="field-label" htmlFor="screenplay-logline">
        Logline
      </label>
      <textarea
        id="screenplay-logline"
        value={draft.loglineDraft}
        maxLength={1000}
        onChange={(event) => draft.setLoglineDraft(event.currentTarget.value)}
        placeholder="A single sentence that captures the central conflict…"
      />
      <div className="details-character-count">{draft.loglineDraft.length}/1000</div>
    </DialogShell>
  );
}
