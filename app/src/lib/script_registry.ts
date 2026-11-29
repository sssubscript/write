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
