import { forceCloseDatabase } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PREFERRED_TRIM_SIZE } from "y-indexeddb";
import * as Y from "yjs";
import { ResilientIndexeddbPersistence } from "./persistence";

/** An IDBOpenDBRequest that fails the way a browser does when storage is unavailable. */
const failingOpenRequest = () => {
  const request = {
    error: new DOMException("Storage is unavailable", "UnknownError"),
    onerror: null as ((event: { target: unknown }) => void) | null,
    onsuccess: null,
    onupgradeneeded: null,
  };
  setTimeout(() => request.onerror?.({ target: request }));
  return request as unknown as IDBOpenDBRequest;
};

const failNextOpens = (count: number) => {
  const open = indexedDB.open.bind(indexedDB);
  let remaining = count;
  return vi.spyOn(indexedDB, "open").mockImplementation((...args) => {
    if (remaining <= 0) return open(...args);
    remaining -= 1;
    return failingOpenRequest();
  });
};

const deleteDatabase = (name: string) =>
  new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });

const countStoredUpdates = (name: string) =>
  new Promise<number>((resolve, reject) => {
    const open = indexedDB.open(name);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const database = open.result;
      const count = database.transaction("updates").objectStore("updates").count();
      count.onsuccess = () => {
        database.close();
        resolve(count.result);
      };
      count.onerror = () => reject(count.error);
    };
  });

const openSynced = async (name: string) => {
  const doc = new Y.Doc();
  const persistence = new ResilientIndexeddbPersistence(name, doc);
  await persistence.whenSynced;
  return { doc, persistence };
};

const storedText = async (name: string) => {
  const { doc, persistence } = await openSynced(name);
  try {
    return doc.getText("script").toString();
  } finally {
    await persistence.destroy();
    doc.destroy();
  }
};

describe("ResilientIndexeddbPersistence", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reopens a connection the browser closed and keeps edits made while it was closed", async () => {
    const name = `closed-connection-${crypto.randomUUID()}`;
    const { doc, persistence } = await openSynced(name);
    doc.getText("script").insert(0, "FADE IN:");

    // Safari closes IndexedDB connections behind the app's back; the next edit used to throw
    // "InvalidStateError: The database connection is closing" from the Yjs update handler.
    persistence.db?.close();
    expect(() => doc.getText("script").insert(8, " INT. HOUSE")).not.toThrow();
    expect(() => doc.getText("script").insert(19, " - DAY")).not.toThrow();
    await persistence.whenConnected();

    doc.getText("script").insert(25, ".");
    await persistence.destroy();
    doc.destroy();

    expect(await storedText(name)).toBe("FADE IN: INT. HOUSE - DAY.");
  });

  it("reconnects when the database reports an unexpected close", async () => {
    const name = `close-event-${crypto.randomUUID()}`;
    const { doc, persistence } = await openSynced(name);
    const original = persistence.db;

    // Simulates the browser closing the connection abnormally, which fires a "close" event.
    if (original)
      forceCloseDatabase(original as unknown as Parameters<typeof forceCloseDatabase>[0]);
    await vi.waitFor(() => {
      expect(persistence.db).not.toBe(original);
      expect(persistence.db).not.toBeNull();
    });

    doc.getText("script").insert(0, "CUT TO:");
    await persistence.destroy();
    doc.destroy();

    expect(await storedText(name)).toBe("CUT TO:");
  });

  it("does not reconnect after being destroyed", async () => {
    const name = `destroyed-${crypto.randomUUID()}`;
    const { doc, persistence } = await openSynced(name);
    await persistence.destroy();

    expect(() => doc.getText("script").insert(0, "THE END")).not.toThrow();
    await persistence.whenConnected();
    expect(persistence.db?.name).toBe(name);
    doc.destroy();
  });

  it("retries a failed reconnect on the next edit without losing edits", async () => {
    const name = `failed-reconnect-${crypto.randomUUID()}`;
    const { doc, persistence } = await openSynced(name);
    doc.getText("script").insert(0, "FADE IN:");

    const open = failNextOpens(1);
    persistence.db?.close();
    doc.getText("script").insert(8, " EXT. BEACH");
    await persistence.whenConnected();
    expect(open).toHaveBeenCalledTimes(1);
    expect(persistence.db).toBeNull();

    // Still disconnected: the next edit starts another reconnect, which succeeds.
    doc.getText("script").insert(19, " - NIGHT");
    await persistence.whenConnected();
    expect(open).toHaveBeenCalledTimes(2);
    expect(persistence.db?.name).toBe(name);

    await persistence.destroy();
    doc.destroy();
    expect(await storedText(name)).toBe("FADE IN: EXT. BEACH - NIGHT");
  });

  it("recreates the stores when the database was deleted while disconnected", async () => {
    const name = `deleted-${crypto.randomUUID()}`;
    const { doc, persistence } = await openSynced(name);
    doc.getText("script").insert(0, "FADE IN:");

    persistence.db?.close();
    await deleteDatabase(name);
    doc.getText("script").insert(8, " INT. CAR");
    await persistence.whenConnected();

    await persistence.destroy();
    doc.destroy();
    // The reopened database starts empty, so the full state stored on reconnect must carry
    // edits from before the deletion too.
    expect(await storedText(name)).toBe("FADE IN: INT. CAR");
  });

  it("closes a reconnected database when destroyed while reconnecting", async () => {
    const name = `destroyed-reconnecting-${crypto.randomUUID()}`;
    const { doc, persistence } = await openSynced(name);

    const open = indexedDB.open.bind(indexedDB);
    const requests: IDBOpenDBRequest[] = [];
    vi.spyOn(indexedDB, "open").mockImplementation((...args) => {
      const request = open(...args);
      requests.push(request);
      return request;
    });
    const close = vi.spyOn(IDBDatabase.prototype, "close");

    persistence.db?.close();
    doc.getText("script").insert(0, "THE END");
    const reconnecting = persistence.whenConnected();
    await persistence.destroy();
    await reconnecting;

    expect(persistence.db).toBeNull();
    expect(requests).toHaveLength(1);
    expect(close.mock.contexts).toContain(requests[0].result);
    doc.destroy();
  });

  it("compacts stored updates once the trim size is reached", async () => {
    const name = `trim-${crypto.randomUUID()}`;
    const { doc, persistence } = await openSynced(name);
    persistence._storeTimeout = 0;

    // Each insert is stored as its own update; past the trim size they are merged into one.
    const text = doc.getText("script");
    for (let i = 0; i <= PREFERRED_TRIM_SIZE; i += 1) text.insert(i, "x");
    expect(persistence._storeTimeoutId).not.toBeNull();
    await vi.waitFor(() => expect(persistence._dbsize).toBe(1));
    expect(persistence._storeTimeoutId).toBeNull();

    await persistence.destroy();
    doc.destroy();
    expect(await countStoredUpdates(name)).toBe(1);
    expect(await storedText(name)).toBe("x".repeat(PREFERRED_TRIM_SIZE + 1));
  });

  it("reconnects when the connection closes before a compaction runs", async () => {
    const name = `trim-closed-${crypto.randomUUID()}`;
    const { doc, persistence } = await openSynced(name);
    const original = persistence.db;
    persistence._storeTimeout = 0;
    persistence._dbsize = PREFERRED_TRIM_SIZE - 1;

    doc.getText("script").insert(0, "SMASH CUT:");
    // The browser closes the connection after the edit is written but before the debounced
    // compaction reads from it.
    original?.close();
    await vi.waitFor(() => {
      expect(persistence.db).not.toBe(original);
      expect(persistence.db).not.toBeNull();
    });
    await persistence.whenConnected();

    await persistence.destroy();
    doc.destroy();
    expect(await storedText(name)).toBe("SMASH CUT:");
  });

  it("rethrows errors that are not caused by a closing connection", async () => {
    const name = `other-error-${crypto.randomUUID()}`;
    const { doc, persistence } = await openSynced(name);
    const failure = new DOMException("Disk full", "QuotaExceededError");
    vi.spyOn(persistence.db as IDBDatabase, "transaction").mockImplementation(() => {
      throw failure;
    });

    expect(() => doc.getText("script").insert(0, "FADE IN:")).toThrow(failure);
    vi.restoreAllMocks();
    await persistence.destroy();
    doc.destroy();
  });
});
