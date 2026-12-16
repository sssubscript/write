import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { configureStalledOpenRecovery, openDatabase } from "./indexeddb_open";
import { prepareDatabase, ResilientIndexeddbPersistence } from "./persistence";

/**
 * Starts creating `name` the way a page that was left mid-open does once the browser freezes it in
 * the back/forward cache: the upgrade never finishes, and every later open waits behind it.
 * Resolves with a function that evicts the frozen page, which aborts its upgrade.
 */
const freezePageCreating = (name: string) =>
  new Promise<() => void>((resolve) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      const transaction = request.transaction as IDBTransaction;
      const store = request.result.createObjectStore("frozen");
      let evicted = false;
      const stayBusy = () => {
        if (!evicted) store.get("frozen").onsuccess = stayBusy;
      };
      stayBusy();
      resolve(() => {
        evicted = true;
        transaction.abort();
      });
    };
    request.onerror = (event) => event.preventDefault();
  });

/** Stubs fetch so that requesting `url` evicts the frozen page, as `Clear-Site-Data: "cache"` does. */
const flushEvicts = (url: string, evict: () => void) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (String(input) === url) evict();
    return new Response(null, { status: 204 });
  });

describe("openDatabase", () => {
  afterEach(() => {
    configureStalledOpenRecovery(undefined);
    vi.restoreAllMocks();
  });

  it("flushes the back/forward cache when an open stalls behind a frozen page", async () => {
    const name = `frozen-upgrade-${crypto.randomUUID()}`;
    const evict = await freezePageCreating(name);
    const fetch = flushEvicts("/cache-flush", evict);
    configureStalledOpenRecovery("/cache-flush", 20);

    const database = await openDatabase(name, 1, (created) => created.createObjectStore("device"));

    expect([...database.objectStoreNames]).toEqual(["device"]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith("/cache-flush", {
      cache: "no-store",
      credentials: "same-origin",
    });
    database.close();
  });

  it("asks for the flush once per page however many opens stall", async () => {
    const name = `frozen-upgrade-${crypto.randomUUID()}`;
    const evict = await freezePageCreating(name);
    let flushes = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      flushes += 1;
      setTimeout(evict, 40);
      return new Response(null, { status: 204 });
    });
    configureStalledOpenRecovery("/cache-flush", 10);

    const opened = await Promise.all(
      [1, 2, 3].map(() => openDatabase(name, 1, (created) => created.createObjectStore("device"))),
    );

    expect(flushes).toBe(1);
    for (const database of opened) database.close();
  });

  it("asks again on a later stalled open when the flush request fails", async () => {
    const name = `frozen-upgrade-${crypto.randomUUID()}`;
    const evict = await freezePageCreating(name);
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockImplementationOnce(async () => {
        evict();
        return new Response(null, { status: 204 });
      });
    configureStalledOpenRecovery("/cache-flush", 10);

    const first = openDatabase(name, 1, (created) => created.createObjectStore("device"));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const second = openDatabase(name, 1, (created) => created.createObjectStore("device"));

    const opened = await Promise.all([first, second]);
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const database of opened) database.close();
  });

  it("does not flush when the open finishes in time", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    configureStalledOpenRecovery("/cache-flush", 1000);

    const database = await openDatabase(`prompt-${crypto.randomUUID()}`, 1, (created) =>
      created.createObjectStore("device"),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(fetch).not.toHaveBeenCalled();
    database.close();
  });

  it("does not flush when the host gave no flush URL", async () => {
    const name = `frozen-upgrade-${crypto.randomUUID()}`;
    const evict = await freezePageCreating(name);
    const fetch = vi.spyOn(globalThis, "fetch");
    configureStalledOpenRecovery(undefined, 10);

    const opening = openDatabase(name, 1, (created) => created.createObjectStore("device"));
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(fetch).not.toHaveBeenCalled();

    evict();
    (await opening).close();
  });

  it("still reports a failed open", async () => {
    await expect(
      openDatabase(`fails-${crypto.randomUUID()}`, 1, () => {
        throw new Error("upgrade failed");
      }),
    ).rejects.toBeTruthy();
  });
});

describe("prepareDatabase", () => {
  afterEach(() => {
    configureStalledOpenRecovery(undefined);
    vi.restoreAllMocks();
  });

  it("opens the draft after a page left while creating it is flushed from the cache", async () => {
    const name = `subscript-editor-left-draft-${crypto.randomUUID()}`;
    const evict = await freezePageCreating(name);
    flushEvicts("/cache-flush", evict);
    configureStalledOpenRecovery("/cache-flush", 20);

    await prepareDatabase(name);
    const doc = new Y.Doc();
    const persistence = new ResilientIndexeddbPersistence(name, doc);
    await persistence.whenSynced;
    doc.getText("script").insert(0, "FADE IN:");
    await persistence.destroy();
    doc.destroy();

    const reopened = new Y.Doc();
    const reader = new ResilientIndexeddbPersistence(name, reopened);
    await reader.whenSynced;
    expect(reopened.getText("script").toString()).toBe("FADE IN:");
    await reader.destroy();
    reopened.destroy();
  });
});
