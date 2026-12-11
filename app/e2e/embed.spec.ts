import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { exportFdx } from "./helpers";

// These specs load the embed bundle (built by global-setup.ts) into a host page that isn't part
// of the app, the way an integrator would. Write needs a secure context, so the host is routed
// on a localhost origin rather than served by the Vite dev server.
const bundlePath = join(
  dirname(dirname(fileURLToPath(import.meta.url))),
  "dist-embed",
  "subscript-write.js",
);
const secureOrigin = "http://localhost:4317";

// Host rules that share class names with Write's own stylesheet (#154).
const hostStyles = `
  .topbar { display: flex; position: sticky; background: rgb(10, 20, 30); margin: 7px; }
  .paragraph { display: inline-block; position: relative; background: rgb(200, 210, 220); margin: 13px; }
`;

const hostPage = (autoMount: boolean) => `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Host page</title>
    <style>${hostStyles}</style>
  </head>
  <body>
    <div class="topbar">Host navigation</div>
    <p class="paragraph">Host copy</p>
    <textarea id="host-notes" aria-label="Host notes"></textarea>
    <div id="host-editable" contenteditable="true">Host editable</div>
    <div id="write"></div>
    <div id="elsewhere"></div>
    <script type="module">
      import * as SubscriptWrite from "/w.js";
      window.SubscriptWrite = SubscriptWrite;
      window.mountWrite = () => {
        window.writeHandle = SubscriptWrite.mount(document.getElementById("write"));
      };
      ${autoMount ? "window.mountWrite();" : ""}
      window.hostReady = true;
    </script>
  </body>
</html>`;

declare global {
  interface Window {
    hostReady?: boolean;
    mountWrite: () => void;
    writeHandle?: { unmount: () => void };
    analyticsCalls: [string, unknown][];
    subscriptWriteAnalytics?: {
      capture: (event: string, properties: unknown) => void;
      setPersonPropertiesOnce?: (properties: unknown) => void;
    };
    hostKeydowns: { key: string; defaultPrevented: boolean }[];
  }
}

const editors = (page: Page) => page.locator(".paragraph-editor[data-paragraph-id]");
const titleInput = (page: Page) => page.getByLabel("Screenplay title");
const savedCards = (page: Page) =>
  page.locator(".provenance-feed .history-card:not(.history-card--working)");

/** Collects uncaught errors on the page so a test can assert there were none. */
function trackPageErrors(page: Page) {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  return errors;
}

/**
 * Routes `origin` to a host page that imports the embed bundle from `/w.js`, opens `path` on it,
 * and waits for the bundle to load. With `autoMount`, the page mounts Write into `#write`.
 */
async function openHost(
  page: Page,
  { path = "/page", autoMount = true, origin = secureOrigin } = {},
) {
  const bundle = await readFile(bundlePath, "utf8");
  await page.route(`${origin}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/w.js") {
      return route.fulfill({ contentType: "text/javascript", body: bundle });
    }
    if (pathname === "/favicon.ico") return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ contentType: "text/html", body: hostPage(autoMount) });
  });
  // Keep sharing from reaching public signaling relays.
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(`${origin}${path}`);
  await page.waitForFunction(() => window.hostReady === true);
  if (autoMount) await waitForEditor(page);
}

/** Waits until an embedded editor has opened its local draft. */
async function waitForEditor(page: Page) {
  await expect(editors(page).first()).toBeVisible();
  await expect(titleInput(page)).not.toHaveValue("Opening local draft…");
}

/** Types at the end of the first paragraph and waits past the edit commit debounce. */
async function typeInFirstParagraph(page: Page, text: string) {
  await editors(page).first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(text);
  await expect(editors(page).first()).toContainText(text);
  await page.waitForTimeout(600);
}

test.describe("embed host isolation", () => {
  // Write's stylesheet uses bare class selectors that restyle the host page.
  test.fixme("mounting keeps the host's own .topbar and .paragraph styles (#154)", async ({
    page,
  }) => {
    await openHost(page, { autoMount: false });
    const hostComputedStyles = () =>
      page.evaluate(() =>
        [".topbar", "p.paragraph"].map((selector) => {
          const style = getComputedStyle(document.querySelector(selector) as Element);
          return {
            selector,
            display: style.display,
            position: style.position,
            background: style.backgroundColor,
            margin: style.margin,
          };
        }),
      );
    const before = await hostComputedStyles();
    expect(before).toEqual([
      {
        selector: ".topbar",
        display: "flex",
        position: "sticky",
        background: "rgb(10, 20, 30)",
        margin: "7px",
      },
      {
        selector: "p.paragraph",
        display: "inline-block",
        position: "relative",
        background: "rgb(200, 210, 220)",
        margin: "13px",
      },
    ]);
    await page.evaluate(() => window.mountWrite());
    await waitForEditor(page);
    expect(await hostComputedStyles()).toEqual(before);
  });

  // Write's shortcuts leave keys typed into the host page's own fields to the host.
  test("Ctrl/Cmd+S in a host textarea is left to the host and saves no version (#153)", async ({
    page,
  }) => {
    await openHost(page);
    await page.getByRole("tab", { name: /History/ }).click();
    await expect(savedCards(page)).toHaveCount(0);
    // Registered after mount, so it sees the event after any window listener Write added.
    await page.evaluate(() => {
      window.hostKeydowns = [];
      window.addEventListener("keydown", (event) => {
        if (!(event.ctrlKey || event.metaKey)) return;
        window.hostKeydowns.push({ key: event.key, defaultPrevented: event.defaultPrevented });
      });
    });
    await page.getByLabel("Host notes").click();
    await page.keyboard.type("Host draft");
    await page.keyboard.press("ControlOrMeta+s");
    await expect
      .poll(() => page.evaluate(() => window.hostKeydowns.filter(({ key }) => key === "s")))
      .toEqual([{ key: "s", defaultPrevented: false }]);
    await page.waitForTimeout(1_000);
    await expect(savedCards(page)).toHaveCount(0);
  });

  test("Ctrl/Cmd+Z in a host contenteditable leaves the screenplay unchanged (#153)", async ({
    page,
  }) => {
    await openHost(page);
    await typeInFirstParagraph(page, "Embedded line");
    await page.locator("#host-editable").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" plus host text");
    await page.keyboard.press("ControlOrMeta+z");
    await page.waitForTimeout(600);
    await expect(editors(page).first()).toContainText("Embedded line");
  });
});

test("an edit in the embedded editor survives unmount, remount and a host reload", async ({
  page,
}) => {
  const errors = trackPageErrors(page);
  await openHost(page);
  await typeInFirstParagraph(page, "Round trip line");

  await page.evaluate(() => window.writeHandle?.unmount());
  await expect(page.locator(".subscript-write")).toHaveCount(0);
  await page.evaluate(() => window.mountWrite());
  await waitForEditor(page);
  await expect(editors(page).first()).toContainText("Round trip line");

  await page.reload();
  await page.waitForFunction(() => window.hostReady === true);
  await waitForEditor(page);
  await expect(editors(page).first()).toContainText("Round trip line");
  expect(errors).toEqual([]);
});

test.describe("<subscript-write> custom element", () => {
  test("the homepage attribute sets the wordmark link", async ({ page }) => {
    await openHost(page, { autoMount: false });
    await page.evaluate(() => {
      const element = document.createElement("subscript-write");
      element.setAttribute("homepage", "https://a.example");
      document.getElementById("write")?.append(element);
    });
    await waitForEditor(page);
    await expect(page.getByRole("link", { name: "Subscript Write home" })).toHaveAttribute(
      "href",
      "https://a.example",
    );
  });

  test("removing the element tears the editor down without errors", async ({ page }) => {
    const errors = trackPageErrors(page);
    await openHost(page, { autoMount: false });
    await page.evaluate(() =>
      document.getElementById("write")?.append(document.createElement("subscript-write")),
    );
    await waitForEditor(page);
    await expect(page.locator(".subscript-write")).toHaveCount(1);

    await page.evaluate(() => document.querySelector("subscript-write")?.remove());
    await expect(page.locator(".subscript-write")).toHaveCount(0);
    await expect(page.locator("subscript-write")).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(errors).toEqual([]);
  });

  test("re-parenting the element remounts it without errors or lost text", async ({ page }) => {
    const errors = trackPageErrors(page);
    await openHost(page, { autoMount: false });
    await page.evaluate(() =>
      document.getElementById("write")?.append(document.createElement("subscript-write")),
    );
    await waitForEditor(page);
    await typeInFirstParagraph(page, "Moved line");

    await page.evaluate(() => {
      const element = document.querySelector("subscript-write") as Element;
      document.getElementById("elsewhere")?.append(element);
    });
    await expect(page.locator("#elsewhere subscript-write .subscript-write")).toHaveCount(1);
    await expect(page.locator(".subscript-write")).toHaveCount(1);
    await waitForEditor(page);
    await expect(editors(page).first()).toContainText("Moved line");
    expect(errors).toEqual([]);
  });
});

test.describe("analytics bridge", () => {
  test("a bridge set after mount receives the FDX export event", async ({ page }) => {
    await openHost(page);
    await page.evaluate(() => {
      window.analyticsCalls = [];
      window.subscriptWriteAnalytics = {
        capture: (event, properties) => window.analyticsCalls.push([event, properties]),
      };
    });
    const { xml } = await exportFdx(page);
    expect(xml).toContain("<FinalDraft");
    await expect
      .poll(() =>
        page.evaluate(() =>
          window.analyticsCalls.filter(([event]) => event === "document exported"),
        ),
      )
      .toEqual([["document exported", { format: "fdx" }]]);
  });

  test("a bridge set after mount receives first-touch before its first event", async ({ page }) => {
    await openHost(page, { path: "/page?utm_source=late" });
    await page.evaluate(() => {
      window.analyticsCalls = [];
      window.subscriptWriteAnalytics = {
        capture: (event, properties) => window.analyticsCalls.push([event, properties]),
        setPersonPropertiesOnce: (properties) => window.analyticsCalls.push(["person", properties]),
      };
    });
    await exportFdx(page);
    await expect
      .poll(() => page.evaluate(() => window.analyticsCalls))
      .toEqual([
        [
          "person",
          {
            referring_domain: "$direct",
            landing_page: `${secureOrigin}/page`,
            utm_source: "late",
          },
        ],
        ["document exported", { format: "fdx" }],
      ]);
  });

  test("a bridge whose capture throws doesn't break the editor", async ({ page }) => {
    const errors = trackPageErrors(page);
    await openHost(page);
    await page.evaluate(() => {
      window.subscriptWriteAnalytics = {
        capture: () => {
          throw new Error("host analytics is down");
        },
      };
    });
    const { xml } = await exportFdx(page);
    expect(xml).toContain("<FinalDraft");
    await typeInFirstParagraph(page, "Still editable");
    expect(errors).toEqual([]);
  });
});

test.describe("host URL", () => {
  test("mounting keeps the host page's fragment", async ({ page }) => {
    await openHost(page, { path: "/page#pricing" });
    expect(new URL(page.url()).hash).toBe("#pricing");
  });

  test("opening and closing the Share dialog keeps the host's fragment parameters", async ({
    page,
  }) => {
    await openHost(page, { path: "/page#tab=pricing&lang=en" });
    await page.getByRole("button", { name: "Share draft" }).click();
    await expect(page.getByRole("dialog", { name: "Share this local draft" })).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const parameters = new URLSearchParams(new URL(page.url()).hash.slice(1));
    expect(new URL(page.url()).pathname).toBe("/page");
    expect(parameters.get("tab")).toBe("pricing");
    expect(parameters.get("lang")).toBe("en");
  });
});

// Without crypto.subtle, opening the draft throws and the title never leaves its placeholder.
test.fixme("a non-secure host origin shows a readable error instead of hanging (#155)", async ({
  page,
}) => {
  await openHost(page, { origin: "http://write-host.test", autoMount: false });
  expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
  await page.evaluate(() => window.mountWrite());
  await expect(page.locator(".subscript-write")).toContainText(/secure/i);
  await expect(titleInput(page)).not.toHaveValue("Opening local draft…");
});
