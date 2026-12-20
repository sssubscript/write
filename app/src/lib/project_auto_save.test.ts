import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { defaultConfig } from "./config";
import type { ScreenplayParagraph } from "./fdx";
import { type DeviceIdentity, digest, loadIdentity, type Signed } from "./identity";
import { LocalProject } from "./project";
import {
  AutoSave,
  autoSaveDelay,
  autoSaveDelayMs,
  collaboratorAutoSaveDelayMs,
} from "./project_auto_save";
import type { Checkpoint } from "./project_types";

// Every writer in a test joins the same room, whose awareness lists all their client ids.
const room = vi.hoisted(() => ({ states: new Map<number, Record<string, unknown>>() }));

vi.mock("y-webrtc", () => ({
  WebrtcProvider: class {
    connected = true;
    signalingConns = [{ connected: true, unsuccessfulReconnects: 0 }];
    awareness: {
      getStates: () => Map<number, Record<string, unknown>>;
      setLocalStateField: (field: string, value: unknown) => void;
      on: () => void;
    };
    constructor(_topic: string, doc: Y.Doc) {
      room.states.set(doc.clientID, {});
      this.awareness = {
        getStates: () => room.states,
        setLocalStateField: (field, value) =>
          room.states.set(doc.clientID, { ...room.states.get(doc.clientID), [field]: value }),
        on: () => undefined,
      };
    }
    on() {}
    destroy() {}
  },
}));

let identity: DeviceIdentity;
const opened: LocalProject[] = [];

beforeAll(async () => {
  identity = await loadIdentity(defaultConfig);
});

afterEach(() => {
  for (const project of opened.splice(0)) project.destroy();
  room.states.clear();
  vi.useRealTimers();
});

const script: ScreenplayParagraph[] = [
  { id: "scene-1", type: "scene-heading", text: "INT. LIGHTHOUSE - NIGHT" },
  { id: "action-1", type: "action", text: "Mara climbs the stairs." },
];

const open = async (options: {
  initialParagraphs?: ScreenplayParagraph[];
  seedEmpty?: boolean;
}) => {
  const project = await LocalProject.open(identity, defaultConfig, {
    projectId: `auto-save-${crypto.randomUUID()}`,
    ...options,
  });
  opened.push(project);
  return project;
};

/** Sends `from`'s changes that `to` has not seen yet. */
const send = (from: LocalProject, to: LocalProject) =>
  Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)), from);

/**
 * Alice's saved script, shared with Bob. Their documents stay in sync from then on unless
 * `live` is false, when only `send` passes changes between them.
 */
const sharedScript = async ({ joinRoom = true, live = true } = {}) => {
  const alice = await open({ initialParagraphs: script });
  await alice.checkpoint("Start");
  const bob = await open({ seedEmpty: false });
  send(alice, bob);
  for (const [from, to] of live
    ? [
        [alice, bob],
        [bob, alice],
      ]
    : []) {
    from.doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin !== to) Y.applyUpdate(to.doc, update, from);
    });
  }
  if (joinRoom) await Promise.all([alice.connect("secret"), bob.connect("secret")]);
  const [leader, follower] = alice.doc.clientID < bob.doc.clientID ? [alice, bob] : [bob, alice];
  return { alice, bob, leader, follower };
};

const versions = (project: LocalProject) => project.snapshot().checkpoints.length;
const texts = (project: LocalProject) => project.snapshot().paragraphs.map(({ text }) => text);

describe("autoSaveDelay", () => {
  it("saves after the usual pause when writing alone", () => {
    expect(autoSaveDelay(7, [])).toBe(autoSaveDelayMs);
    expect(autoSaveDelay(7, [7])).toBe(autoSaveDelayMs);
  });

  it("lets the writer with the lowest client id in the room save first", () => {
    expect(autoSaveDelay(3, [7, 3, 9])).toBe(autoSaveDelayMs);
    expect(autoSaveDelay(7, [7, 3, 9])).toBe(autoSaveDelayMs + collaboratorAutoSaveDelayMs);
  });
});

describe("automatic saves in a shared draft", () => {
  it("saves one automatic version when two writers pause together (#358)", async () => {
    const { alice, bob, leader, follower } = await sharedScript();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    alice.updateParagraph("scene-1", `${script[0].text} ALICE`);
    bob.updateParagraph("action-1", `${script[1].text} BOB`);
    await Promise.all([alice.flushPendingEdits(), bob.flushPendingEdits()]);
    expect(texts(bob)).toEqual(texts(alice));

    await vi.advanceTimersByTimeAsync(autoSaveDelayMs);
    await vi.waitFor(() => expect(versions(leader)).toBe(2));
    await vi.waitFor(() => expect(follower.snapshot().hasUnsavedChanges).toBe(false));
    expect(leader.snapshot().hasUnsavedChanges).toBe(false);

    await vi.advanceTimersByTimeAsync(collaboratorAutoSaveDelayMs * 2);
    for (const project of [alice, bob]) {
      expect(versions(project)).toBe(2);
      expect(project.snapshot().currentVersionId).toBe(leader.snapshot().currentVersionId);
      expect(project.snapshot().hasUnsavedChanges).toBe(false);
    }
  });

  it("waits for the room's last edit before saving automatically", async () => {
    const { leader, follower } = await sharedScript();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    leader.updateParagraph("scene-1", `${script[0].text} FIRST`);
    await vi.advanceTimersByTimeAsync(autoSaveDelayMs - 1_000);
    follower.updateParagraph("action-1", `${script[1].text} SECOND`);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(versions(leader)).toBe(1);
    expect(leader.snapshot().hasUnsavedChanges).toBe(true);

    await vi.advanceTimersByTimeAsync(autoSaveDelayMs);
    await vi.waitFor(() => expect(versions(leader)).toBe(2));
    await vi.waitFor(() => expect(follower.snapshot().hasUnsavedChanges).toBe(false));
    await vi.advanceTimersByTimeAsync(collaboratorAutoSaveDelayMs * 2);
    expect(versions(follower)).toBe(2);
    expect(leader.snapshot().hasUnsavedChanges).toBe(false);
  });

  it("keeps the script unsaved when a collaborator's version differs from it", async () => {
    const { alice, bob } = await sharedScript({ joinRoom: false, live: false });
    bob.updateParagraph("action-1", `${script[1].text} BOB`);
    alice.updateParagraph("scene-1", `${script[0].text} ALICE`);
    const aliceVersion = await alice.saveWorkingCopy();
    send(alice, bob);

    expect(bob.snapshot().currentVersionId).toBe(aliceVersion);
    await vi.waitFor(() => expect(texts(bob)[0]).toBe(`${script[0].text} ALICE`));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(bob.snapshot().hasUnsavedChanges).toBe(true);
  });

  it("clears the unsaved script when a collaborator's version matches it", async () => {
    const { alice, bob } = await sharedScript({ joinRoom: false, live: false });
    bob.updateParagraph("action-1", `${script[1].text} BOB`);
    send(bob, alice);
    const aliceVersion = await alice.saveWorkingCopy();
    send(alice, bob);

    expect(bob.snapshot().currentVersionId).toBe(aliceVersion);
    await vi.waitFor(() => expect(bob.snapshot().hasUnsavedChanges).toBe(false));
    expect(await bob.saveWorkingCopy()).toBe(aliceVersion);
    expect(versions(bob)).toBe(2);
  });
});

describe("AutoSave", () => {
  const state = { paragraphs: script, annotations: [] };
  const versionOf = async (versionState: typeof state) =>
    ({
      payload: { id: crypto.randomUUID(), stateHash: await digest(versionState) },
    }) as Signed<Checkpoint>;

  const setup = ({ unsaved = true } = {}) => {
    const doc = new Y.Doc();
    const stores = {
      meta: doc.getMap<string>("meta"),
      paragraphStore: doc.getArray<Y.Map<unknown>>("paragraphs"),
      annotationStore: doc.getArray<never>("annotations"),
      checkpointStore: doc.getArray<Signed<Checkpoint>>("checkpoints"),
    };
    const save = vi.fn();
    const keep = vi.fn();
    const autoSave = new AutoSave({
      stores,
      clientId: () => 5,
      roomClientIds: () => [5],
      hasUnsavedChanges: () => unsaved,
      versionState: () => state,
      save,
      keep,
    });
    doc.on("afterTransaction", autoSave.follow);
    /** Applies `change` as a collaborator's transaction. */
    const remote = (change: () => void) => Y.transact(doc, change, "peer", false);
    /** Records a collaborator's version and makes it the current one. */
    const recordRemote = (version: Signed<Checkpoint>) =>
      remote(() => {
        stores.checkpointStore.push([version]);
        stores.meta.set("currentVersionId", version.payload.id);
      });
    /** Records a collaborator's version of `versionState`. */
    const remoteVersion = async (versionState: typeof state) => {
      const version = await versionOf(versionState);
      recordRemote(version);
      return version;
    };
    return { doc, stores, autoSave, save, keep, remote, recordRemote, remoteVersion };
  };

  it("saves once the writer pauses, and not after a cancel", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { autoSave, save } = setup();
    autoSave.noteActivity();
    await vi.advanceTimersByTimeAsync(autoSaveDelayMs - 1);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledOnce();

    autoSave.noteActivity();
    autoSave.cancel();
    autoSave.cancel();
    await vi.advanceTimersByTimeAsync(autoSaveDelayMs * 2);
    expect(save).toHaveBeenCalledOnce();
  });

  it("restarts a pending save when a collaborator changes the script", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { doc, stores, autoSave, save, remote } = setup();
    remote(() => stores.paragraphStore.push([new Y.Map()]));
    await vi.advanceTimersByTimeAsync(autoSaveDelayMs);
    expect(save).not.toHaveBeenCalled();

    autoSave.noteActivity();
    await vi.advanceTimersByTimeAsync(autoSaveDelayMs - 1_000);
    remote(() => stores.paragraphStore.push([new Y.Map()]));
    doc.transact(() => stores.paragraphStore.push([new Y.Map()]));
    await vi.advanceTimersByTimeAsync(autoSaveDelayMs - 1);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledOnce();
  });

  it("keeps a collaborator's version that matches the unsaved script", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { autoSave, save, keep, remoteVersion } = setup();
    autoSave.noteActivity();
    const version = await remoteVersion(state);
    await vi.waitFor(() => expect(keep).toHaveBeenCalledWith(version));
    await vi.advanceTimersByTimeAsync(autoSaveDelayMs * 2);
    expect(save).not.toHaveBeenCalled();
  });

  it("ignores a collaborator's version that differs from the script", async () => {
    const { keep, remoteVersion } = setup();
    await remoteVersion({ paragraphs: [], annotations: [] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(keep).not.toHaveBeenCalled();
  });

  it("ignores a matching version once the writer has edited since", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { autoSave, save, keep, recordRemote } = setup();
    recordRemote(await versionOf(state));
    autoSave.noteActivity();
    await vi.advanceTimersByTimeAsync(autoSaveDelayMs);
    expect(keep).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledOnce();
  });

  it("ignores collaborators' versions when nothing is unsaved", async () => {
    const { keep, remoteVersion } = setup({ unsaved: false });
    await remoteVersion(state);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(keep).not.toHaveBeenCalled();
  });
});
