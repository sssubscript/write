import { type BrowserContext, test as base, expect, type Page } from "@playwright/test";
import {
  exportArchive,
  exportFdx,
  fdxDocument,
  importFdx,
  openFreshDraft,
  paragraphs,
  typeParagraphs,
} from "./helpers";
import { closeShareDialog, connection, join, share, test as writers } from "./writers";

// These specs install a recording `window.subscriptWriteAnalytics` on the standalone app, the way
// a host page that serves Write would, and assert on what the bridge receives.

type Recorded =
  | { kind: "capture"; event: string; properties: Record<string, unknown> }
  | { kind: "person"; properties: Record<string, unknown> };

declare global {
  interface Window {
    recordedAnalytics: Recorded[];
  }
}

/** Installs a bridge that records every call, before any of the context's pages load. */
async function recordAnalytics(context: BrowserContext) {
  await context.addInitScript(() => {
    window.recordedAnalytics = [];
    const copy = (value: unknown) => JSON.parse(JSON.stringify(value ?? {}));
    const bridge = {
      capture: (event: string, properties: unknown) =>
        window.recordedAnalytics.push({ kind: "capture", event, properties: copy(properties) }),
      setPersonPropertiesOnce: (properties: unknown) =>
        window.recordedAnalytics.push({ kind: "person", properties: copy(properties) }),
    };
    window.subscriptWriteAnalytics = bridge;
  });
}

const recorded = (page: Page) => page.evaluate(() => window.recordedAnalytics ?? []);

/** The `[event, properties]` pairs captured after the first `from` calls. */
const events = async (page: Page, from = 0) =>
  (await recorded(page))
    .slice(from)
    .flatMap((call) => (call.kind === "capture" ? [[call.event, call.properties]] : []));

const personProperties = async (page: Page) =>
  (await recorded(page)).flatMap((call) => (call.kind === "person" ? [call.properties] : []));

const opened = (shared: boolean) => ["document opened", { shared }];

/** Waits until the editor has opened its script, so the open event has been sent. */
async function waitForEditor(page: Page) {
  await expect(paragraphs(page).first()).toBeVisible();
  await expect(page.getByLabel("Screenplay title")).not.toHaveValue("Opening local draft…");
}

const title = (page: Page) => page.getByLabel("Screenplay title");
const scriptList = (page: Page) => page.getByRole("navigation", { name: "Scripts" });

async function createScript(page: Page, name: string) {
  await page.getByRole("tab", { name: /Scripts/ }).click();
  await scriptList(page)
    .getByRole("button", { name: /New script/ })
    .click();
  await page.getByLabel("Title", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create blank script" }).click();
  await expect(title(page)).toHaveValue(name);
  await waitForEditor(page);
}

async function switchTo(page: Page, name: string) {
  await page.getByRole("tab", { name: /Scripts/ }).click();
  await scriptList(page).getByRole("button", { name, exact: false }).click();
  await expect(title(page)).toHaveValue(name);
  await waitForEditor(page);
}

const test = base;

/** Installs the recorder before the page loads, as a host that sets the bridge up front does. */
const withBridge = () =>
  test.beforeEach(async ({ context }) => {
    await recordAnalytics(context);
  });

test.describe("first-touch attribution", () => {
  withBridge();

  test("the first visit's UTMs, referrer and landing page are sent and kept on later visits", async ({
    page,
    baseURL,
  }) => {
    const expected = {
      utm_source: "news",
      utm_campaign: "spring",
      referring_domain: "$direct",
      landing_page: `${new URL(baseURL ?? "").origin}/`,
    };
    await page.goto("/?utm_source=news&utm_campaign=%20spring%20#welcome");
    await waitForEditor(page);
    // Dev builds run StrictMode, which calls it twice per load: assert on the values only.
    await expect.poll(() => personProperties(page)).not.toEqual([]);
    for (const properties of await personProperties(page)) expect(properties).toEqual(expected);

    await page.goto("/?utm_source=other&utm_medium=email&utm_campaign=fall");
    await waitForEditor(page);
    await expect.poll(() => personProperties(page)).not.toEqual([]);
    for (const properties of await personProperties(page)) expect(properties).toEqual(expected);
  });
});

test.describe("document events", () => {
  withBridge();

  test("a load emits exactly one document opened, not shared", async ({ page }) => {
    await openFreshDraft(page);
    await expect.poll(() => events(page)).toEqual([opened(false)]);
    await page.waitForTimeout(600);
    expect(await events(page)).toEqual([opened(false)]);
  });

  test("New script emits document created, then document opened", async ({ page }) => {
    await openFreshDraft(page);
    const before = (await recorded(page)).length;
    await createScript(page, "Second");
    await expect
      .poll(() => events(page, before))
      .toEqual([["document created", {}], opened(false)]);
  });

  test("Import FDX emits document created, then document opened, and switching scripts emits document opened", async ({
    page,
  }) => {
    await openFreshDraft(page);
    await title(page).fill("Original");
    await title(page).press("Enter");
    const beforeImport = (await recorded(page)).length;
    await importFdx(page, "Imported.fdx", fdxDocument([{ type: "Action", text: "From a file." }]));
    await expect(title(page)).toHaveValue("Imported");
    await waitForEditor(page);
    // Importing creates a script, so it counts as `document created` (#269).
    await expect
      .poll(() => events(page, beforeImport))
      .toEqual([["document created", {}], opened(false)]);

    const beforeSwitch = (await recorded(page)).length;
    await switchTo(page, "Original");
    await expect.poll(() => events(page, beforeSwitch)).toEqual([opened(false)]);
    await page.waitForTimeout(600);
    expect(await events(page, beforeImport)).toEqual([
      ["document created", {}],
      opened(false),
      opened(false),
    ]);
  });

  test("each export emits one document exported with only allowed properties and no text", async ({
    page,
  }) => {
    await openFreshDraft(page);
    await title(page).fill("Zebra Crossing Secret");
    await title(page).press("Enter");
    await typeParagraphs(page, ["INT. QUOKKA HIDEOUT - NIGHT"]);
    await page.waitForTimeout(600);

    const beforeFdx = (await recorded(page)).length;
    await exportFdx(page);
    await expect
      .poll(() => events(page, beforeFdx))
      .toEqual([["document exported", { format: "fdx" }]]);
    const beforeArchive = (await recorded(page)).length;
    await exportArchive(page);
    await expect
      .poll(() => events(page, beforeArchive))
      .toEqual([["document exported", { format: "subscript" }]]);

    const allowed: Record<string, string[]> = {
      "document created": [],
      "document opened": ["shared"],
      "document exported": ["format"],
    };
    for (const call of await recorded(page)) {
      if (call.kind !== "capture") continue;
      expect(Object.keys(allowed)).toContain(call.event);
      for (const key of Object.keys(call.properties)) expect(allowed[call.event]).toContain(key);
    }
    const sent = JSON.stringify(await recorded(page));
    for (const text of ["Zebra", "Crossing", "QUOKKA", "HIDEOUT"]) expect(sent).not.toContain(text);
  });
});

writers.describe("shared sessions", () => {
  writers.beforeEach(async ({ alice, bob }) => {
    await recordAnalytics(alice.context);
    await recordAnalytics(bob.context);
  });

  writers(
    "an invite link and a #room= reload open shared; / opens not shared",
    async ({ alice, bob }) => {
      await openFreshDraft(alice.page);
      await typeParagraphs(alice.page, ["INT. LIGHTHOUSE - NIGHT"]);
      const beforeShare = (await recorded(alice.page)).length;
      const link = await share(alice.page);
      await closeShareDialog(alice.page);
      // Sharing the open script sends nothing: it stays opened as not shared until the next open.
      await alice.page.waitForTimeout(600);
      expect(await events(alice.page, beforeShare)).toEqual([]);

      const bobPage = await join(bob, link);
      await expect(connection(bobPage)).toHaveText("2 in room");
      await expect.poll(() => events(bobPage)).toEqual([opened(true)]);

      await bobPage.reload();
      expect(new URL(bobPage.url()).hash).toContain("room=");
      await waitForEditor(bobPage);
      await expect.poll(() => events(bobPage)).toEqual([opened(true)]);

      await bobPage.goto("/");
      await waitForEditor(bobPage);
      await expect(connection(bobPage)).toHaveText("Local only");
      await expect.poll(() => events(bobPage)).toEqual([opened(false)]);
    },
  );

  writers.fixme(
    "pasting the invite link again into a tab with the shared script open rejoins the room (#261)",
    async ({ alice, bob }) => {
      await openFreshDraft(alice.page);
      await typeParagraphs(alice.page, ["INT. LIGHTHOUSE - NIGHT"]);
      const link = await share(alice.page);
      await closeShareDialog(alice.page);

      const bobPage = await join(bob, link);
      await expect(connection(bobPage)).toHaveText("2 in room");
      await bobPage.goto("/");
      await waitForEditor(bobPage);
      await expect(connection(bobPage)).toHaveText("Local only");

      const before = (await recorded(bobPage)).length;
      await bobPage.evaluate((hash) => {
        location.hash = hash;
      }, new URL(link).hash);
      await expect(connection(bobPage)).toHaveText("2 in room");
      await expect.poll(() => events(bobPage, before)).toEqual([opened(true)]);
    },
  );
});

test.describe("a bridge set after mount", () => {
  /** Opens the app at `path` with no bridge, then installs the recorder. */
  async function lateBridge(page: Page, path: string) {
    await page.goto(path);
    await waitForEditor(page);
    await page.evaluate(() => {
      window.recordedAnalytics = [];
      const bridge = {
        capture: (event: string, properties: unknown) =>
          window.recordedAnalytics.push({
            kind: "capture",
            event,
            properties: JSON.parse(JSON.stringify(properties ?? {})),
          }),
        setPersonPropertiesOnce: (properties: unknown) =>
          window.recordedAnalytics.push({
            kind: "person",
            properties: JSON.parse(JSON.stringify(properties ?? {})),
          }),
      };
      window.subscriptWriteAnalytics = bridge;
    });
  }

  test("receives later events", async ({ page }) => {
    await lateBridge(page, "/");
    await createScript(page, "Late");
    await expect.poll(() => events(page)).toEqual([["document created", {}], opened(false)]);
  });

  test.fixme("receives first-touch attribution (#262)", async ({ page }) => {
    await lateBridge(page, "/?utm_source=late");
    await createScript(page, "Late");
    await expect.poll(() => personProperties(page)).not.toEqual([]);
    for (const properties of await personProperties(page)) {
      expect(properties).toMatchObject({ utm_source: "late", referring_domain: "$direct" });
    }
  });
});
