/**
 * Tells a writer that a collaborator checked out a saved version with Edit from here, which
 * replaced the script they were working in, including any edits made since that version.
 */
export function CollaboratorRestoreNotice({
  version,
  onDismiss,
}: {
  version: string | null;
  onDismiss: () => void;
}) {
  if (!version) return null;
  return (
    <div className="collaborator-restore-notice" role="status">
      <span>
        A collaborator restored the script to <strong>{version}</strong>. Edits made after that
        version were replaced.
      </span>
      <button className="quiet-button" type="button" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  );
}
