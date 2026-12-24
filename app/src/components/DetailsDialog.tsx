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

/** A field the writer has edited, with the saved value it was edited from. */
type EditedField<T> = { value: T; base: T } | null;

const sameGenres = (a: string[], b: string[]) =>
  a.length === b.length && a.every((genre, index) => genre === b[index]);

/**
 * Tracks the details dialog's drafts. A field the writer hasn't edited keeps showing the
 * script's saved value, so a collaborator's change that arrives while the dialog is open
 * appears in it. Saving writes only the fields the writer changed.
 */
export function useDetailsDraft(details: { logline: string; genres: string[] }) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [logline, setLogline] = useState<EditedField<string>>(null);
  const [genres, setGenres] = useState<EditedField<string[]>>(null);
  const openDetails = () => {
    setLogline(null);
    setGenres(null);
    setDetailsOpen(true);
  };
  const setLoglineDraft = (value: string) =>
    setLogline((edited) => ({ value, base: edited?.base ?? details.logline }));
  const setGenreDraft = (update: (selected: string[]) => string[]) =>
    setGenres((edited) => ({
      value: update(edited?.value ?? details.genres),
      base: edited?.base ?? details.genres,
    }));
  /** The fields the writer changed from the values they started editing. */
  const changedDetails = () => ({
    ...(logline && logline.value.trim() !== logline.base.trim() ? { logline: logline.value } : {}),
    ...(genres && !sameGenres(genres.value, genres.base) ? { genres: genres.value } : {}),
  });
  return {
    detailsOpen,
    setDetailsOpen,
    openDetails,
    loglineDraft: logline?.value ?? details.logline,
    setLoglineDraft,
    genreDraft: genres?.value ?? details.genres,
    setGenreDraft,
    changedDetails,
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
    project?.updateDetails(draft.changedDetails());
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
