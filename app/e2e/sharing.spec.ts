import { expect, type Page } from "@playwright/test";
import {
  fdxDocument,
  importFdx,
  openFreshDraft,
  paragraphs,
  renderedParagraphs,
  typeParagraphs,
} from "./helpers";
import { closeShareDialog, connection, join, share, test, type Writer } from "./writers";

const title = (page: Page) => page.getByLabel("Screenplay title");
const texts = async (page: Page) => (await renderedParagraphs(page)).map(({ text }) => text);
const scriptList = (page: Page) => page.getByRole("navigation", { name: "Scripts" });

async function setTitle(page: Page, value: string) {
  await title(page).fill(value);
  await title(page).press("Enter");
  await expect(title(page)).toHaveValue(value);
}

async function createScript(page: Page, name: string) {
  await page.getByRole("tab", { name: /Scripts/ }).click();
  await scriptList(page)
    .getByRole("button", { name: /New script/ })
    .click();
  await page.getByLabel("Title", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create blank script" }).click();
  await expect(title(page)).toHaveValue(name);
}

async function rename(page: Page, name: string) {
  const input = page.getByLabel("Local device username");
  await input.fill(name);
  await input.blur();
}

/** Alice shares a two-paragraph script titled "Shared Pilot" and Bob joins it in a new tab. */
async function sharedPilot(alice: Writer, bob: Writer) {
  await openFreshDraft(alice.page);
  await setTitle(alice.page, "Shared Pilot");
  await typeParagraphs(alice.page, PILOT);
  const link = await share(alice.page);
  await closeShareDialog(alice.page);
  const bobPage = await join(bob, link);
  await expect(title(bobPage)).toHaveValue("Shared Pilot");
  await expect.poll(() => texts(bobPage)).toEqual(PILOT);
  return { link, bobPage };
}

const PILOT = ["INT. LIGHTHOUSE - NIGHT", "Mara climbs the stairs."];
const FEATURE = ["INT. KITCHEN - DAY", "Alice cooks."];

/** Clicks the end of the paragraph whose text is `text`. */
async function clickEndOf(page: Page, text: string) {
  await paragraphs(page)
    .filter({ has: page.locator(".paragraph-editor", { hasText: new RegExp(`^${text}$`) }) })
    .locator(".paragraph-editor")
    .click();
  await page.keyboard.press("End");
}

test("a shared draft syncs title, paragraphs and typing both ways", async ({ alice, bob }) => {
  const { bobPage } = await sharedPilot(alice, bob);
  await expect(connection(alice.page)).toHaveText("2 in room");
  await expect(connection(bobPage)).toHaveText("2 in room");

  await clickEndOf(bobPage, "Mara climbs the stairs.");
  await bobPage.keyboard.type(" Bob was here.");
  await expect
    .poll(() => texts(alice.page))
    .toEqual(["INT. LIGHTHOUSE - NIGHT", "Mara climbs the stairs. Bob was here."]);

  await clickEndOf(alice.page, "INT. LIGHTHOUSE - NIGHT");
  await alice.page.keyboard.type(" AGAIN");
  await expect.poll(() => texts(bobPage)).toContain("INT. LIGHTHOUSE - NIGHT AGAIN");

  await setTitle(alice.page, "Shared Pilot, Revised");
  await expect(title(bobPage)).toHaveValue("Shared Pilot, Revised");
  await setTitle(bobPage, "Shared Pilot, Bob's Cut");
  await expect(title(alice.page)).toHaveValue("Shared Pilot, Bob's Cut");
});

test("a collaborator's rename never replaces the title being typed (#373)", async ({
  alice,
  bob,
}) => {
  const { bobPage } = await sharedPilot(alice, bob);
  await expect(connection(bobPage)).toHaveText("2 in room");

  await title(bobPage).fill("Bob is typing a long ti");
  await setTitle(alice.page, "Alice title");
  // Updates arrive in order, so once this edit reaches Bob, so has Alice's rename.
  await clickEndOf(alice.page, "Mara climbs the stairs.");
  await alice.page.keyboard.type(" Synced.");
  await expect.poll(() => texts(bobPage)).toContain("Mara climbs the stairs. Synced.");

  await expect(title(bobPage)).toHaveValue("Bob is typing a long ti");
  await title(bobPage).press("End");
  await bobPage.keyboard.type("tle");
  await title(bobPage).press("Enter");
  await expect(title(bobPage)).toHaveValue("Bob is typing a long title");
  await expect(title(alice.page)).toHaveValue("Bob is typing a long title");
});

test("saving details keeps a collaborator's newer logline and genres (#381)", async ({
  alice,
  bob,
}) => {
  const dialog = (page: Page) => page.getByRole("dialog", { name: "Screenplay details" });
  const genre = (page: Page, name: string) =>
    dialog(page).getByRole("button", { name, exact: true });
  const logline = (page: Page) => dialog(page).getByLabel("Logline");
  const topbarLogline = (page: Page) => page.locator(".document-logline");
  const openDetails = async (page: Page) => {
    await page.getByRole("button", { name: "Edit screenplay details" }).click();
    await expect(dialog(page)).toBeVisible();
  };
  const saveDetails = async (page: Page) => {
    await dialog(page).getByRole("button", { name: "Save details" }).click();
    await expect(dialog(page)).toBeHidden();
  };

  const { bobPage } = await sharedPilot(alice, bob);
  await openDetails(alice.page);
  await genre(alice.page, "Drama").click();
  await logline(alice.page).fill("L1");
  await saveDetails(alice.page);
  await expect(topbarLogline(bobPage)).toHaveText("L1");

  await openDetails(bobPage);
  await expect(logline(bobPage)).toHaveValue("L1");
  await openDetails(alice.page);
  await logline(alice.page).fill("L2 by Alice");
  await genre(alice.page, "Horror").click();
  await saveDetails(alice.page);

  // Bob's open dialog follows Alice's save, and a no-change save keeps it.
  await expect(logline(bobPage)).toHaveValue("L2 by Alice");
  await expect(genre(bobPage, "Horror")).toHaveAttribute("aria-pressed", "true");
  await saveDetails(bobPage);
  await expect(topbarLogline(alice.page)).toHaveText("L2 by Alice");
  await expect(topbarLogline(bobPage)).toHaveText("L2 by Alice");

  // Bob edits only the logline while Alice drops Drama: both changes are kept.
  await openDetails(bobPage);
  await logline(bobPage).fill("Bob's logline");
  await openDetails(alice.page);
  await genre(alice.page, "Drama").click();
  await saveDetails(alice.page);
  await expect(genre(bobPage, "Drama")).toHaveAttribute("aria-pressed", "false");
  await saveDetails(bobPage);
  for (const page of [alice.page, bobPage]) {
    await expect(topbarLogline(page)).toHaveText("Bob's logline");
    await openDetails(page);
    await expect(genre(page, "Horror")).toHaveAttribute("aria-pressed", "true");
    await expect(genre(page, "Drama")).toHaveAttribute("aria-pressed", "false");
  }
});

test("joining keeps the recipient's own draft out of the shared script (#135)", async ({
  alice,
  bob,
}) => {
  await openFreshDraft(bob.page);
  await typeParagraphs(bob.page, ["BOB PRIVATE DRAFT"]);
  await bob.page.waitForTimeout(600);

  const { bobPage } = await sharedPilot(alice, bob);
  await bobPage.waitForTimeout(1000);
  await expect(title(bobPage)).toHaveValue("Shared Pilot");
  expect(await texts(bobPage)).toEqual(PILOT);
  expect(await texts(alice.page)).toEqual(PILOT);

  // Bob's own draft is still in his Scripts list with only his text.
  const local = await bob.context.newPage();
  await openFreshDraft(local);
  await local.getByRole("tab", { name: /Scripts/ }).click();
  const scripts = scriptList(local).getByRole("button", { name: /^(?!.*New script)/ });
  let found = false;
  for (let index = 0; index < (await scripts.count()); index++) {
    await scripts.nth(index).click();
    await expect(paragraphs(local).first()).toBeVisible();
    if ((await texts(local)).includes("BOB PRIVATE DRAFT")) {
      expect(await texts(local)).toEqual(["BOB PRIVATE DRAFT"]);
      found = true;
      break;
    }
  }
  expect(found).toBe(true);
});

test("a sharer's reload reopens the shared script without leaking their draft (#135)", async ({
  alice,
  bob,
}) => {
  await openFreshDraft(alice.page);
  await typeParagraphs(alice.page, ["ALICE LOCAL ONLY"]);
  await createScript(alice.page, "Beta");
  await typeParagraphs(alice.page, ["INT. BETA - DAY"]);
  const link = await share(alice.page);
  await closeShareDialog(alice.page);

  await alice.page.reload();
  await expect(title(alice.page)).toHaveValue("Beta");
  await expect.poll(() => texts(alice.page)).toEqual(["INT. BETA - DAY"]);

  const bobPage = await join(bob, link);
  await expect(connection(bobPage)).toHaveText("2 in room");
  await expect.poll(() => texts(bobPage)).toEqual(["INT. BETA - DAY"]);
  await bobPage.waitForTimeout(1000);
  expect(await texts(bobPage)).not.toContain("ALICE LOCAL ONLY");
});

test("switching scripts leaves the room and never syncs the other script (#136)", async ({
  alice,
  bob,
}) => {
  const { bobPage } = await sharedPilot(alice, bob);
  await expect(connection(bobPage)).toHaveText("2 in room");

  await createScript(alice.page, "Unshared");
  await typeParagraphs(alice.page, ["UNSHARED SECRET"]);
  await expect(connection(alice.page)).toHaveText("Local only");
  await expect(connection(bobPage)).toHaveText("1 in room");

  await bobPage.waitForTimeout(1000);
  expect(await texts(bobPage)).toEqual(PILOT);
  await expect(title(bobPage)).not.toHaveValue("Unshared");
});

test("reopening an unfilled invite script from the Scripts list never seeds it (#179)", async ({
  alice,
  bob,
}) => {
  await openFreshDraft(alice.page);
  await setTitle(alice.page, "Shared Feature");
  await typeParagraphs(alice.page, FEATURE);
  const link = await share(alice.page);
  await closeShareDialog(alice.page);
  await alice.page.close();

  // Nobody who has the script is in the room, so Bob's copy stays unfilled.
  await openFreshDraft(bob.page);
  const bobPage = await bob.context.newPage();
  await bobPage.goto(link);
  await expect(connection(bobPage)).toHaveText("1 in room");
  await bobPage.getByRole("tab", { name: /Scripts/ }).click();
  const scripts = scriptList(bobPage).getByRole("button", { name: /^(?!.*New script)/ });
  await expect(scripts).toHaveCount(2);
  // Leave the invite script for Bob's own draft, then come back to it from the list.
  await scripts.nth(1).click();
  await expect(connection(bobPage)).toHaveText("Local only");
  await scripts.nth(1).click();
  await expect(connection(bobPage)).toHaveText("Local only");
  await bobPage.waitForTimeout(600);
  expect(await texts(bobPage)).toEqual([]);
  await bobPage.close();

  const alicePage = await join(alice, link);
  const rejoined = await join(bob, link);
  await expect(connection(rejoined)).toHaveText("2 in room");
  await expect.poll(() => texts(rejoined)).toEqual(FEATURE);
  await rejoined.waitForTimeout(1000);
  for (const page of [alicePage, rejoined]) {
    await expect(title(page)).toHaveValue("Shared Feature");
    expect(await texts(page)).toEqual(FEATURE);
  }
});

test("pasting an invite link into an open tab joins the room (#140)", async ({ alice, bob }) => {
  await openFreshDraft(alice.page);
  await typeParagraphs(alice.page, PILOT);
  const link = await share(alice.page);

  await openFreshDraft(bob.page);
  await bob.page.goto(link);
  await expect(connection(bob.page)).toHaveText("2 in room");
  await expect.poll(() => texts(bob.page)).toEqual(PILOT);
});

test("pasting the invite link for the reopened shared script rejoins its room (#261)", async ({
  alice,
  bob,
}) => {
  const { link, bobPage } = await sharedPilot(alice, bob);
  await expect(connection(bobPage)).toHaveText("2 in room");

  // Opening Write without the link reopens the shared script, local only.
  await bobPage.goto("/");
  await expect(title(bobPage)).toHaveValue("Shared Pilot");
  await expect(connection(bobPage)).toHaveText("Local only");

  // Pasting the invite link only changes the fragment, so the page doesn't reload.
  await bobPage.goto(link);
  await expect(connection(bobPage)).toHaveText("2 in room");
  await expect(connection(alice.page)).toHaveText("2 in room");
  await clickEndOf(bobPage, "Mara climbs the stairs.");
  await bobPage.keyboard.type(" Back again.");
  await expect.poll(() => texts(alice.page)).toContain("Mara climbs the stairs. Back again.");
});

test.describe("presence", () => {
  /** Bob names himself, then joins Alice's shared draft. */
  async function namedBob(alice: Writer, bob: Writer) {
    await openFreshDraft(bob.page);
    await rename(bob.page, "Bea Writer");
    return sharedPilot(alice, bob);
  }

  test("a collaborator's avatar shows their name", async ({ alice, bob }) => {
    await namedBob(alice, bob);
    const stack = alice.page.getByLabel("1 collaborators present");
    await expect(stack.locator('i[title="Bea Writer"]')).toHaveText("B");
  });

  test("renaming updates the name collaborators see (#138)", async ({ alice, bob }) => {
    const { bobPage } = await namedBob(alice, bob);
    const stack = alice.page.getByLabel("1 collaborators present");
    await expect(stack.locator('i[title="Bea Writer"]')).toHaveText("B");

    await rename(bobPage, "Zed Writer");
    await expect(stack.locator('i[title="Zed Writer"]')).toHaveText("Z");
  });

  test("a collaborator's caret appears in the paragraph they edit (#137)", async ({
    alice,
    bob,
  }) => {
    const { bobPage } = await namedBob(alice, bob);
    await clickEndOf(bobPage, "Mara climbs the stairs.");

    const edited = paragraphs(alice.page).filter({ hasText: "Mara climbs the stairs." });
    await expect(edited.locator('[aria-label="Bea Writer\'s cursor"]')).toBeVisible();
    await expect(alice.page.locator(".remote-caret")).toHaveCount(1);
  });

  test("a collaborator's pointer label follows their mouse", async ({ alice, bob }) => {
    const { bobPage } = await namedBob(alice, bob);
    const pointer = alice.page.getByLabel("Bea Writer's pointer");
    const box = await bobPage.locator(".screenplay-page").first().boundingBox();
    if (!box) throw new Error("Bob's page has no bounding box");

    await bobPage.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.2);
    await expect(pointer).toBeVisible();
    const first = await pointer.boundingBox();

    await bobPage.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.6);
    await expect.poll(async () => (await pointer.boundingBox())?.x).toBeGreaterThan(first?.x ?? 0);
    await expect.poll(async () => (await pointer.boundingBox())?.y).toBeGreaterThan(first?.y ?? 0);
  });

  test("a collaborator's pointer shows only on the page they point at (#428)", async ({
    alice,
    bob,
  }) => {
    await openFreshDraft(bob.page);
    await rename(bob.page, "Bea Writer");
    await openFreshDraft(alice.page);
    const actions = Array.from({ length: 50 }, (_, index) => ({
      type: "Action",
      text: `Action ${index + 1}`,
    }));
    await importFdx(alice.page, "Pages.fdx", fdxDocument(actions));
    const pagesOf = (page: Page) => page.locator("section.screenplay-page[data-page-number]");
    // Where 50 Actions break depends on the platform's font metrics: two pages on macOS,
    // three on Linux CI. The test only needs more than one page, and Bob seeing the same ones.
    await expect(pagesOf(alice.page).last()).toContainText("Action 50");
    const pageCount = await pagesOf(alice.page).count();
    expect(pageCount).toBeGreaterThanOrEqual(2);
    const link = await share(alice.page);
    await closeShareDialog(alice.page);
    const bobPage = await join(bob, link);
    await expect(pagesOf(bobPage)).toHaveCount(pageCount);
    await expect(connection(alice.page)).toHaveText("2 in room");

    const pointerOn = (pageNumber: number) =>
      pagesOf(alice.page)
        .nth(pageNumber - 1)
        .getByLabel("Bea Writer's pointer");
    // Hovering scrolls the page into view clear of the top bar first.
    const pointAt = (pageNumber: number) =>
      pagesOf(bobPage)
        .nth(pageNumber - 1)
        .hover({ position: { x: 300, y: 300 } });

    await pointAt(1);
    await expect(pointerOn(1)).toHaveCount(1);
    await expect(alice.page.locator(".remote-pointer")).toHaveCount(1);

    await pointAt(2);
    await expect(pointerOn(2)).toHaveCount(1);
    await expect(alice.page.locator(".remote-pointer")).toHaveCount(1);
  });
});

test("the invite link's secret never reaches the signaling server (#139)", async ({
  alice,
  bob,
  broker,
}) => {
  const { link } = await sharedPilot(alice, bob);
  const secret = new URLSearchParams(new URL(link).hash.slice(1)).get("room");
  expect(secret).toBeTruthy();
  expect(broker.frames.length).toBeGreaterThan(0);
  for (const frame of broker.frames) expect(frame).not.toContain(secret);
});

test("Copy invite link copies the link shown in the dialog", async ({ alice }) => {
  await alice.context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openFreshDraft(alice.page);
  const link = await share(alice.page);
  await alice.page.getByRole("button", { name: "Copy invite link" }).click();
  await expect.poll(() => alice.page.evaluate(() => navigator.clipboard.readText())).toBe(link);
});

declare global {
  interface Window {
    relayDown?: boolean;
  }
}

test("the top bar says when no signaling relay is reachable, and recovers (#275)", async ({
  alice,
  bob,
}) => {
  // While `relayDown` is set, Alice's relay sockets go to a closed local port instead, as an
  // unreachable or misconfigured relay would; clearing it lets them reach the broker again.
  await alice.context.addInitScript(() => {
    window.relayDown = true;
    const RealWebSocket = window.WebSocket;
    window.WebSocket = class extends RealWebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        const relay = !/^wss?:\/\/(127\.0\.0\.1|localhost)/.test(String(url));
        super(relay && window.relayDown ? "ws://127.0.0.1:9/" : url, protocols);
      }
    };
  });
  await openFreshDraft(alice.page);
  await typeParagraphs(alice.page, PILOT);
  const link = await share(alice.page);
  await closeShareDialog(alice.page);

  await expect(connection(alice.page)).toHaveText("Can't reach relay");
  await expect(connection(alice.page)).toHaveClass(/is-unreachable/);
  await expect(connection(alice.page)).not.toHaveClass(/is-connected/);

  await alice.page.evaluate(() => {
    window.relayDown = false;
  });
  await expect(connection(alice.page)).toHaveText("1 in room");
  await expect(connection(alice.page)).toHaveClass(/is-connected/);

  const bobPage = await join(bob, link);
  await expect(connection(bobPage)).toHaveText("2 in room");
  await expect.poll(() => texts(bobPage)).toEqual(PILOT);
});

/** Switches to Annotate and saves a Comment note on `[start, end)` of the paragraph's text. */
async function commentOn(page: Page, paragraph: number, start: number, end: number, body: string) {
  await page.getByRole("tablist", { name: "Mode" }).getByRole("tab", { name: "Annotate" }).click();
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  await page.evaluate(
    ([index, from, to]) => {
      const root = document.querySelectorAll<HTMLElement>(".annotation-selectable")[index];
      const text = document.createTreeWalker(root, NodeFilter.SHOW_TEXT).nextNode()!;
      const range = document.createRange();
      range.setStart(text, from);
      range.setEnd(text, to);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
      root.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    },
    [paragraph, start, end],
  );
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Add context for collaborators…").fill(body);
  await dialog.getByRole("button", { name: "Sign and add" }).click();
  await expect(dialog).toBeHidden();
}

const noteCard = (page: Page) => page.locator(".note-card");

test("editing a collaborator's annotated paragraph keeps the note theirs (#285)", async ({
  alice,
  bob,
}) => {
  const { bobPage } = await sharedPilot(alice, bob);
  await rename(alice.page, "Alice");
  await rename(bobPage, "Bob");

  await commentOn(bobPage, 1, 0, 3, "bob's note");
  await expect(noteCard(alice.page)).toHaveCount(1);
  await expect(noteCard(alice.page).locator("strong")).toHaveText("Bob");
  const signature = await noteCard(bobPage).locator("code").textContent();

  await paragraphs(alice.page).nth(1).locator(".paragraph-editor").click();
  await alice.page.keyboard.press("Home");
  await alice.page.keyboard.type("Then ");
  await title(alice.page).focus();
  await expect.poll(() => texts(alice.page)).toContain("Then Mara climbs the stairs.");
  // Bob is still in Annotate, which shows the text without editors.
  await expect(bobPage.locator(".annotation-selectable").nth(1)).toHaveText(
    "Then Mara climbs the stairs.",
  );

  for (const page of [alice.page, bobPage]) {
    await expect(noteCard(page).locator("blockquote")).toHaveText("Mar");
    await expect(
      paragraphs(page).nth(1).locator(".annotation-backdrop .annotation-comment"),
    ).toHaveText("Mar");
    await expect(noteCard(page).locator("strong")).toHaveText("Bob");
    await expect(noteCard(page).locator("code")).toHaveText(signature!);
  }
  await expect(noteCard(bobPage).getByRole("button", { name: "Remove" })).toHaveCount(1);
  await expect(noteCard(alice.page).getByRole("button", { name: "Remove" })).toHaveCount(0);
  await expect(alice.page.locator(".audit-stamp strong")).toHaveText(
    /^(\d+)\/\1 signatures verified$/,
  );
});
