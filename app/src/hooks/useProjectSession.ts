import { type MutableRefObject, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Analytics } from "../lib/analytics";
import type { WriteConfig } from "../lib/config";
import type { FdxNote, RevisionSets, ScreenplayParagraph } from "../lib/fdx";
import type { TitlePageLine } from "../lib/fdx_title_page";
import { type DeviceIdentity, insecureContextMessage, openIdentity } from "../lib/identity";
import { LocalProject, type ProjectSnapshot } from "../lib/project";
import {
  initialScriptId,
  listScripts,
  roomForScript,
  type ScriptRecord,
  saveLastOpenedScript,
  saveScript,
  scriptForRoom,
  scriptIdForRoom,
} from "../lib/script_registry";
import { restoreSignInFragment } from "../lib/sign_in_return";
import type { FocusParagraph } from "./useEditorCaret";

type PendingImport = {
  projectId: string;
  paragraphs: ScreenplayParagraph[];
  titlePage: TitlePageLine[];
  notes: FdxNote[];
  revisions: RevisionSets | null;
};

type SessionGuard = { active: boolean; opened: LocalProject | null };

type SessionOptions = {
  config: WriteConfig;
  /** The identity in use when switching scripts. */
  identity: DeviceIdentity | null;
  projectId: string;
  room: string | null;
  title: string;
  pendingImport: MutableRefObject<PendingImport | null>;
};

const pendingImportFor = ({ pendingImport, projectId }: SessionOptions) =>
  pendingImport.current?.projectId === projectId ? pendingImport.current : undefined;

const importedParagraphs = (options: SessionOptions) => pendingImportFor(options)?.paragraphs;

// A script that belongs to a share room takes the room's document, however it is opened (a link,
// the Scripts list or a reload). A blank document of its own would merge into the shared script.
const seedsEmptyScript = ({ projectId, room }: SessionOptions) =>
  !room && !roomForScript(projectId);

// Identity loading can't be cancelled, so its result (or failure) is ignored after unmount.
async function openSession(
  guard: SessionGuard,
  options: SessionOptions,
  onOpened: (identity: DeviceIdentity, project: LocalProject) => void,
  onIdentity: (identity: DeviceIdentity) => void,
) {
  const opening = await openIdentity(options.config, options.identity).catch((error) => {
    if (guard.active) throw error;
    return null;
  });
  if (!guard.active || !opening) return;
  const { identity, late } = opening;
  const project = await LocalProject.open(identity, options.config, {
    projectId: options.projectId,
    initialTitle: options.title,
    initialParagraphs: importedParagraphs(options),
    initialTitlePage: pendingImportFor(options)?.titlePage,
    initialNotes: pendingImportFor(options)?.notes,
    initialRevisions: pendingImportFor(options)?.revisions,
    seedEmpty: seedsEmptyScript(options),
  });
  guard.opened = project;
  if (!guard.active) return project.destroy();
  if (importedParagraphs(options)) options.pendingImport.current = null;
  onOpened(identity, project);
  // The provider answered after the script opened, so switch the open script to its answer.
  const answer = await late?.catch(() => null);
  if (!guard.active || !answer) return;
  project.setIdentity(answer);
  onIdentity(answer);
}

const sharedRoom = () => new URLSearchParams(location.hash.slice(1)).get("room");

// Coming back from the provider's sign-in page, the URL has lost its fragment, room included.
const returnedRoom = () => {
  restoreSignInFragment();
  return sharedRoom();
};

// Only the script a share room belongs to joins it; any other script stays local.
const joinedRoom = (room: string | null, projectId: string) =>
  room && scriptForRoom(room) === projectId ? room : null;

/** The script a share link opens, remembered as the last-open script so a reload reopens it. */
const openRoomScript = (room: string) => {
  const id = scriptIdForRoom(room);
  saveLastOpenedScript(id);
  return id;
};

// Another script must never join the shared script's room, so leaving the script leaves the room.
const clearSharedRoomFragment = () => {
  const parameters = new URLSearchParams(location.hash.slice(1));
  if (!parameters.has("room")) return;
  parameters.delete("room");
  const rest = parameters.toString();
  const hash = rest ? `#${rest}` : "";
  history.replaceState(null, "", `${location.pathname}${location.search}${hash}`);
};

/**
 * Calls `onLinked` with the room of an invite link pasted into this tab, unless the open script
 * has already joined that room. Returns the unsubscribe function.
 */
const listenForLinkedRooms = (
  openProject: MutableRefObject<LocalProject | null>,
  onLinked: (room: string) => void,
) => {
  const joinLinkedRoom = () => {
    const linked = sharedRoom();
    if (linked && linked !== openProject.current?.room) onLinked(linked);
  };
  addEventListener("hashchange", joinLinkedRoom);
  return () => removeEventListener("hashchange", joinLinkedRoom);
};

const joinSharedRoom = (project: LocalProject, room: string | null, analytics: Analytics) => {
  if (room) void project.connect(room);
  analytics.track("document opened", { shared: Boolean(room) });
};

const openErrorMessage = (error: unknown) =>
  error instanceof Error && error.message === insecureContextMessage
    ? insecureContextMessage
    : "Write could not open your local draft. Reload the page to try again.";

const isOpenedDraftTitle = (title: string) => Boolean(title) && title !== "Opening local draft…";

/**
 * The open script: the device identity, the local project for the selected script, the list of
 * scripts on this device, and switching or creating scripts. `onLeave` runs before an invite link
 * pasted into the open tab swaps the open script for the link's room.
 */
export function useProjectSession(
  config: WriteConfig,
  analytics: Analytics,
  focus: {
    setFocusParagraphId: (paragraphId: string | null) => void;
    focusParagraph: FocusParagraph;
  },
  onLeave: () => void = () => {},
) {
  const [identity, setIdentity] = useState<DeviceIdentity | null>(null);
  const currentIdentity = useRef(identity);
  currentIdentity.current = identity;
  const [project, setProject] = useState<LocalProject | null>(null);
  // The share room in the URL, if any.
  const [room, setRoom] = useState(returnedRoom);
  // A share link opens the script that room belongs to (a new one the first time this device
  // joins it); otherwise reopen the last-open script.
  const [projectId, setProjectId] = useState(() =>
    room ? openRoomScript(room) : initialScriptId(),
  );
  const [scripts, setScripts] = useState<ScriptRecord[]>(() => listScripts());
  const [scenePanelTab, setScenePanelTab] = useState<"scenes" | "scripts">("scenes");
  const [newScriptOpen, setNewScriptOpen] = useState(false);
  const [newScriptTitle, setNewScriptTitle] = useState("");
  const [pendingProjectTitle, setPendingProjectTitle] = useState("Untitled screenplay");
  // Paragraphs an import opens into a brand-new script, keyed by that script's id.
  const pendingImport = useRef<PendingImport | null>(null);
  // Why the open script failed to open, shown instead of leaving the editor loading forever.
  const [openError, setOpenError] = useState<string | null>(null);

  useEffect(() => {
    const guard: SessionGuard = { active: true, opened: null };
    const joined = joinedRoom(room, projectId);
    const options = {
      config,
      identity: currentIdentity.current,
      projectId,
      room: joined,
      title: pendingProjectTitle,
      pendingImport,
    };
    setOpenError(null);
    const onOpened = (loadedIdentity: DeviceIdentity, loadedProject: LocalProject) => {
      setIdentity(loadedIdentity);
      setProject(loadedProject);
      focus.setFocusParagraphId(loadedProject.snapshot().paragraphs[0]?.id || null);
      joinSharedRoom(loadedProject, joined, analytics);
    };
    openSession(guard, options, onOpened, setIdentity).catch((error: unknown) => {
      if (!guard.active) return;
      console.error(error);
      setOpenError(openErrorMessage(error));
    });
    return () => {
      guard.active = false;
      guard.opened?.destroy();
    };
  }, [analytics, config, pendingProjectTitle, projectId, room]);

  // Pasting an invite link into this tab only changes the URL fragment, which doesn't reload the
  // page, so join the link's room the same way opening it in a new tab would. Sharing updates the
  // fragment with replaceState, which fires no hashchange, and a link to the room the open script
  // already joined changes nothing. A link to the open script's room joins it when the script was
  // reopened local only, such as at `/` (#261).
  const openProject = useRef(project);
  openProject.current = project;
  useEffect(() =>
    listenForLinkedRooms(openProject, (linked) => {
      onLeave();
      focus.focusParagraph(null);
      setProject(null);
      setRoom(linked);
      setProjectId(openRoomScript(linked));
    }),
  );

  const leaveSharedRoom = () => {
    clearSharedRoomFragment();
    setRoom(null);
  };

  // Every script the writer creates, blank or imported, counts as created. The draft opened
  // automatically on a first visit does not go through here, so it is never counted.
  const openNewScript = (nextProjectId: string, title: string) => {
    flushSync(() => {
      leaveSharedRoom();
      setNewScriptOpen(false);
      setNewScriptTitle("");
      setPendingProjectTitle(title);
      setScripts(saveScript({ id: nextProjectId, title, updatedAt: new Date().toISOString() }));
      setScenePanelTab("scripts");
      setProject(null);
      setProjectId(nextProjectId);
    });
    saveLastOpenedScript(nextProjectId);
    document.querySelector<HTMLElement>(".editor-stage")?.scrollTo({ top: 0 });
    focus.focusParagraph(null);
    analytics.track("document created");
  };

  const openImportedScript = (
    title: string,
    paragraphs: ScreenplayParagraph[],
    titlePage: TitlePageLine[] = [],
    notes: FdxNote[] = [],
    revisions: RevisionSets | null = null,
  ) => {
    const nextProjectId = crypto.randomUUID();
    pendingImport.current = { projectId: nextProjectId, paragraphs, titlePage, notes, revisions };
    openNewScript(nextProjectId, title);
  };

  const createScript = () => {
    openNewScript(crypto.randomUUID(), newScriptTitle.trim() || "Untitled screenplay");
  };

  const switchScript = (nextProjectId: string, onLeave: () => void) => {
    if (nextProjectId === projectId) return;
    onLeave();
    leaveSharedRoom();
    focus.focusParagraph(null);
    setProject(null);
    setProjectId(nextProjectId);
    saveLastOpenedScript(nextProjectId);
  };

  // A rename must reach the open project too, so collaborators and new edits see the new name.
  // The project adopts it while it is still saving, so a save started meanwhile signs with it.
  const renameIdentity = (pending: Promise<DeviceIdentity>) => {
    project?.adoptIdentity(pending);
    pending.then(setIdentity, () => undefined);
  };

  return {
    identity,
    onRenameIdentity: renameIdentity,
    project,
    openError,
    projectId,
    scripts,
    setScripts,
    scenePanelTab,
    setScenePanelTab,
    newScriptOpen,
    setNewScriptOpen,
    newScriptTitle,
    setNewScriptTitle,
    openImportedScript,
    createScript,
    switchScript,
  };
}

/** Records the open script's current title in this device's script list. */
export function useSavedScriptTitle(
  session: Pick<ReturnType<typeof useProjectSession>, "project" | "projectId" | "setScripts">,
  snapshot: Pick<ProjectSnapshot, "title" | "paragraphs">,
) {
  const { project, projectId, setScripts } = session;
  useEffect(() => {
    if (!project || !isOpenedDraftTitle(snapshot.title)) return;
    setScripts(
      saveScript({ id: projectId, title: snapshot.title, updatedAt: new Date().toISOString() }),
    );
  }, [project, projectId, snapshot.paragraphs.length, snapshot.title]);
}
