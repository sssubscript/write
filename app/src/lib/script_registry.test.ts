import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  initialScriptId,
  listScripts,
  roomForScript,
  saveLastOpenedScript,
  saveScript,
  saveSharedRoom,
  scriptForRoom,
  scriptIdForRoom,
} from "./script_registry";

const storage = new Map<string, string>();

beforeEach(() => {
  storage.clear();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) || null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("script registry", () => {
  it("keeps separate scripts and moves the most recently saved script first", () => {
    saveScript({ id: "first", title: "First draft", updatedAt: "2026-08-01T00:00:00.000Z" });
    saveScript({ id: "second", title: "Second draft", updatedAt: "2026-08-02T00:00:00.000Z" });

    expect(listScripts().map((script) => script.id)).toEqual(["second", "first"]);
  });

  it("reopens the last-opened script while it is still listed", () => {
    expect(initialScriptId()).toBe("local-draft");
    saveScript({ id: "beta", title: "Beta", updatedAt: "2026-08-01T00:00:00.000Z" });
    saveLastOpenedScript("beta");
    expect(initialScriptId()).toBe("beta");

    saveLastOpenedScript("gone");
    expect(initialScriptId()).toBe("local-draft");
  });

  it("lists no scripts when the stored list is not valid JSON", () => {
    storage.set("subscript.editor.scripts.v1", "{not json");

    expect(listScripts()).toEqual([]);
  });

  it("opens the fallback script when storage cannot be read", () => {
    saveScript({ id: "beta", title: "Beta", updatedAt: "2026-08-01T00:00:00.000Z" });
    saveLastOpenedScript("beta");
    vi.spyOn(localStorage, "getItem").mockImplementation(() => {
      throw new Error("storage unavailable");
    });

    expect(initialScriptId()).toBe("local-draft");
    expect(initialScriptId("welcome")).toBe("welcome");
  });

  it("gives a share room its own script and remembers which script shares each room", () => {
    const joined = scriptIdForRoom("invite");
    expect(joined).not.toBe("local-draft");
    expect(scriptIdForRoom("invite")).toBe(joined);
    expect(roomForScript(joined)).toBe("invite");

    saveSharedRoom("mine", "beta");
    expect(scriptIdForRoom("mine")).toBe("beta");
    expect(roomForScript("beta")).toBe("mine");
    expect(scriptForRoom("constructor")).toBeUndefined();
    expect(roomForScript("local-draft")).toBeUndefined();
  });

  it("treats unreadable share rooms as none and tolerates storage that cannot be written", () => {
    storage.set("subscript.editor.sharedRooms.v1", "[]");
    expect(scriptForRoom("invite")).toBeUndefined();
    storage.set("subscript.editor.sharedRooms.v1", "{not json");
    expect(roomForScript("beta")).toBeUndefined();

    vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(() => saveSharedRoom("invite", "beta")).not.toThrow();
  });
});
