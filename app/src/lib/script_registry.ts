export type ScriptRecord = {
  id: string;
  title: string;
  updatedAt: string;
};

const storageKey = "subscript.editor.scripts.v1";

export const listScripts = (): ScriptRecord[] => {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || "[]") as ScriptRecord[];
    return stored.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  } catch {
    return [];
  }
};

export const saveScript = (record: ScriptRecord) => {
  const next = [record, ...listScripts().filter((script) => script.id !== record.id)];
  localStorage.setItem(storageKey, JSON.stringify(next));
  return next;
};

const lastOpenedKey = "subscript.editor.lastScript.v1";

/** Remembers the script that was last opened on this device, so a reload reopens it. */
export const saveLastOpenedScript = (id: string) => {
  try {
    localStorage.setItem(lastOpenedKey, id);
  } catch {
    // Storage may be unavailable (private mode, quota); reopening the default draft is fine.
  }
};

/**
 * The script to open first: the last-opened script while it is still in this device's script
 * list, otherwise the default local draft.
 */
export const initialScriptId = (fallback = "local-draft") => {
  try {
    const id = localStorage.getItem(lastOpenedKey);
    return id && listScripts().some((script) => script.id === id) ? id : fallback;
  } catch {
    return fallback;
  }
};

const sharedRoomsKey = "subscript.editor.sharedRooms.v1";

const sharedRooms = (): Record<string, string> => {
  try {
    const stored = JSON.parse(localStorage.getItem(sharedRoomsKey) || "{}");
    return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
  } catch {
    return {};
  }
};

/** The script on this device that collaborates in a share room, if any. */
export const scriptForRoom = (room: string): string | undefined =>
  Object.hasOwn(sharedRooms(), room) ? sharedRooms()[room] : undefined;

/** The share room a script on this device collaborates in, if any. */
export const roomForScript = (id: string) =>
  Object.entries(sharedRooms()).find(([, script]) => script === id)?.[0];

/** Remembers which script a share room belongs to, so only that script ever joins it. */
export const saveSharedRoom = (room: string, id: string) => {
  try {
    localStorage.setItem(sharedRoomsKey, JSON.stringify({ ...sharedRooms(), [room]: id }));
  } catch {
    // Storage may be unavailable; the room still works for this session.
  }
};

/**
 * The script a share link opens: the script this device already shares or joined in that room,
 * otherwise a new script of its own, so joining never merges another script into the room.
 */
export const scriptIdForRoom = (room: string) => {
  const existing = scriptForRoom(room);
  if (existing) return existing;
  const id = crypto.randomUUID();
  saveSharedRoom(room, id);
  return id;
};
