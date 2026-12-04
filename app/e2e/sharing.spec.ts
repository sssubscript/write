import { type BrowserContext, test as base, expect, type Page } from "@playwright/test";
import { openFreshDraft, paragraphs, renderedParagraphs, typeParagraphs } from "./helpers";
import { SignalingBroker } from "./signaling";

type Writer = { context: BrowserContext; page: Page };

/**
 * Two writers in separate browser contexts (separate storage, like two devices), with their
 * signaling routed to one in-process broker so peers find each other without public relays.
 */
const test = base.extend<{ broker: SignalingBroker; alice: Writer; bob: Writer }>({
  broker: async ({}, use) => {
    await use(new SignalingBroker());
  },
  alice: async ({ browser, baseURL, broker }, use) => {
    const context = await browser.newContext({ baseURL });
    await broker.attach(context);
    await use({ context, page: await context.newPage() });
    await context.close();
  },
  bob: async ({ browser, baseURL, broker }, use) => {
    const context = await browser.newContext({ baseURL });
    await broker.attach(context);
    await use({ context, page: await context.newPage() });
    await context.close();
  },
});

// Without this, Chromium hides host candidates behind mDNS names that two contexts on one
// machine can't resolve: signaling succeeds ("2 in room") but no WebRTC data ever arrives.
test.use({ launchOptions: { args: ["--disable-features=WebRtcHideLocalIpsWithMdns"] } });

const title = (page: Page) => page.getByLabel("Screenplay title");
const connection = (page: Page) => page.locator(".connection");
const texts = async (page: Page) => (await renderedParagraphs(page)).map(({ text }) => text);
const scriptList = (page: Page) => page.getByRole("navigation", { name: "Scripts" });

async function setTitle(page: Page, value: string) {
  await title(page).fill(value);
  await title(page).press("Enter");
  await expect(title(page)).toHaveValue(value);
}

/** Clicks Share draft and returns the invite link shown in the dialog, leaving it open. */
async function share(page: Page) {
  await page.getByRole("button", { name: "Share draft" }).click();
  const dialog = page.getByRole("dialog", { name: "Share this local draft" });
  const link = await dialog.getByRole("textbox").inputValue();
  expect(link).toContain("#room=");
  return link;
}

async function closeShareDialog(page: Page) {
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/** Opens the invite link in a new tab of the writer's browser, as following the link would. */
async function join(writer: Writer, link: string) {
  const page = await writer.context.newPage();
  await page.goto(link);
  await expect(paragraphs(page).first()).toBeVisible();
  return page;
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

test("revisiting an unfilled invite from the Scripts list leaves the sharer's script alone (#179)", async ({
  alice,
  bob,
}) => {
  // Alice shares a titled script, then leaves, so nobody who has it is in the room.
  await openFreshDraft(alice.page);
  await setTitle(alice.page, "Shared Feature");
  await typeParagraphs(alice.page, FEATURE);
  const link = await share(alice.page);
  await closeShareDialog(alice.page);
  await alice.page.waitForTimeout(600);
  await alice.page.close();

  // Bob has his own draft, opens the invite (still empty), and switches away and back.
  await openFreshDraft(bob.page);
  await setTitle(bob.page, "Bob Draft");
  await bob.page.waitForTimeout(600);
  // The invite opens empty, with no paragraphs, until a collaborator who has it joins.
  const invite = await bob.context.newPage();
  await invite.goto(link);
  await expect(connection(invite)).toHaveText("1 in room");
  expect(await texts(invite)).toEqual([]);
  await invite.getByRole("tab", { name: /Scripts/ }).click();
  await scriptList(invite)
    .getByRole("button", { name: /Bob Draft/ })
    .click();
  await expect(title(invite)).toHaveValue("Bob Draft");
  await scriptList(invite)
    .getByRole("button", { name: /^(?!.*(New script|Bob Draft))/ })
    .click();
  await expect(title(invite)).not.toHaveValue("Bob Draft");
  await invite.waitForTimeout(600);
  await invite.close();

  // Both rejoin through the link.
  const alicePage = await join(alice, link);
  const bobPage = await join(bob, link);
  await expect(connection(alicePage)).toHaveText("2 in room");
  await expect(connection(bobPage)).toHaveText("2 in room");
  for (const page of [alicePage, bobPage]) {
    await expect(title(page)).toHaveValue("Shared Feature");
    await expect.poll(() => texts(page)).toEqual(FEATURE);
  }
  await bobPage.waitForTimeout(1000);
  for (const page of [alicePage, bobPage]) {
    await expect(title(page)).toHaveValue("Shared Feature");
    expect(await renderedParagraphs(page)).toEqual([
      { type: "scene-heading", text: FEATURE[0] },
      { type: "action", text: FEATURE[1] },
    ]);
  }
});

const FEATURE = ["INT. KITCHEN - DAY", "Alice cooks."];

test("pasting an invite link into an open tab joins the room (#140)", async ({ alice, bob }) => {
  await openFreshDraft(alice.page);
  await typeParagraphs(alice.page, PILOT);
  const link = await share(alice.page);

  await openFreshDraft(bob.page);
  await bob.page.goto(link);
  await expect(connection(bob.page)).toHaveText("2 in room");
  await expect.poll(() => texts(bob.page)).toEqual(PILOT);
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
