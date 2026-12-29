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

// Wider than 1400px, so the presence stack is shown in the top bar.
test.use({ viewport: { width: 1600, height: 900 } });

const title = (page: Page) => page.getByLabel("Screenplay title");
const texts = async (page: Page) => (await renderedParagraphs(page)).map(({ text }) => text);
const avatars = (page: Page) => page.locator(".presence-stack i");
const stack = (page: Page) => page.locator(".presence-stack");
const pages = (page: Page) => page.locator("section.screenplay-page[data-page-number]");

const PILOT = ["INT. LIGHTHOUSE - NIGHT", "Mara climbs the stairs."];

async function rename(page: Page, name: string) {
  const input = page.getByLabel("Local device username");
  await input.fill(name);
  await input.blur();
}

/** Opens a fresh draft in the writer's first tab and names the writer. */
async function named(writer: Writer, name: string) {
  await openFreshDraft(writer.page);
  await rename(writer.page, name);
  return writer;
}

/** Alice shares a two-paragraph script and returns its invite link. */
async function sharePilot(alice: Writer) {
  await typeParagraphs(alice.page, PILOT);
  const link = await share(alice.page);
  await closeShareDialog(alice.page);
  return link;
}

/** Joins through the invite link and waits for the shared paragraphs. */
async function joinPilot(writer: Writer, link: string) {
  const page = await join(writer, link);
  await expect.poll(() => texts(page)).toEqual(PILOT);
  return page;
}

/** Checks the room count, the collaborator label, and that each avatar is one of `others`. */
async function expectRoom(page: Page, others: string[]) {
  // Five writers' WebRTC connections can take a while to settle on a busy runner.
  await expect(connection(page)).toHaveText(`${others.length + 1} in room`, { timeout: 20_000 });
  await expect(stack(page)).toBeVisible();
  await expect(stack(page)).toHaveAttribute("aria-label", `${others.length} collaborators present`);
  await expect(avatars(page)).toHaveCount(Math.min(others.length, 3));
  for (const avatar of await avatars(page).all()) {
    const name = await avatar.getAttribute("title");
    expect(others).toContain(name);
    await expect(avatar).toHaveText(name?.slice(0, 1).toUpperCase() ?? "");
  }
}

test.describe("several writers", () => {
  // Each test opens up to five browser contexts.
  test.slow();
  const NAMES = ["Alma", "Bea", "Cyd", "Dov", "Eli"];

  /** Five named writers in one room; returns each writer's page in the shared script. */
  async function fiveWriters(alice: Writer, newWriter: () => Promise<Writer>) {
    await named(alice, NAMES[0]);
    const link = await sharePilot(alice);
    const roomPages = [alice.page];
    for (const name of NAMES.slice(1)) {
      roomPages.push(await joinPilot(await named(await newWriter(), name), link));
    }
    return roomPages;
  }

  test("five writers each see five in the room and three avatars", async ({ alice, newWriter }) => {
    const roomPages = await fiveWriters(alice, newWriter);
    for (const [index, page] of roomPages.entries()) {
      await expectRoom(
        page,
        NAMES.filter((_, other) => other !== index),
      );
    }
  });

  test("closing a tab and switching scripts drop out of everyone's room", async ({
    alice,
    newWriter,
  }) => {
    const roomPages = await fiveWriters(alice, newWriter);
    const [, , , dov, eli] = roomPages;
    await expectRoom(alice.page, ["Bea", "Cyd", "Dov", "Eli"]);

    await eli.close({ runBeforeUnload: true });
    await dov.getByRole("tab", { name: /Scripts/ }).click();
    await dov
      .getByRole("navigation", { name: "Scripts" })
      .getByRole("button", { name: /New script/ })
      .click();
    await dov.getByLabel("Title", { exact: true }).fill("Dov's own");
    await dov.getByRole("button", { name: "Create blank script" }).click();
    await expect(title(dov)).toHaveValue("Dov's own");

    for (const [index, page] of roomPages.slice(0, 3).entries()) {
      await expect(connection(page)).toHaveText("3 in room", { timeout: 10_000 });
      await expectRoom(
        page,
        NAMES.slice(0, 3).filter((_, other) => other !== index),
      );
    }
  });

  test("a writer's second tab counts as another collaborator", async ({ alice, bob }) => {
    await named(alice, "Alma");
    const link = await sharePilot(alice);
    await named(bob, "Bea");
    await joinPilot(bob, link);
    await joinPilot(bob, link);

    // Documents current behavior: each tab is its own peer, so Bea shows up twice.
    await expectRoom(alice.page, ["Bea", "Bea"]);
  });
});

test.describe("pointers on multi-page scripts", () => {
  test.fixme("a pointer appears only on the page it is over (#428)", async ({ alice, bob }) => {
    await named(alice, "Alma");
    await named(bob, "Bea");
    await importFdx(
      alice.page,
      "Long.fdx",
      fdxDocument(
        Array.from({ length: 50 }, (_, index) => ({ type: "Action", text: `Action ${index + 1}` })),
      ),
    );
    await expect.poll(() => pages(alice.page).count()).toBeGreaterThan(1);
    const pageCount = await pages(alice.page).count();
    const link = await share(alice.page);
    await closeShareDialog(alice.page);
    const bobPage = await join(bob, link);
    await expect(pages(bobPage)).toHaveCount(pageCount);

    const pointer = alice.page.getByLabel("Bea's pointer");
    const pointAt = async (pageIndex: number) => {
      const target = pages(bobPage).nth(pageIndex);
      await target.scrollIntoViewIfNeeded();
      const box = await target.boundingBox();
      if (!box) throw new Error(`Bob's page ${pageIndex + 1} has no bounding box`);
      await bobPage.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.3);
    };

    await pointAt(0);
    await expect(pointer).toHaveCount(1);
    await expect(pages(alice.page).nth(0).getByLabel("Bea's pointer")).toHaveCount(1);

    await pointAt(1);
    await expect(pages(alice.page).nth(1).getByLabel("Bea's pointer")).toHaveCount(1);
    await expect(pointer).toHaveCount(1);
  });
});

test.fixme("an avatar shows a whole leading emoji (#430)", async ({ alice, bob }) => {
  await named(alice, "Alma");
  const link = await sharePilot(alice);
  await named(bob, "👩‍💻 Coder");
  await joinPilot(bob, link);

  await expect(avatars(alice.page)).toHaveCount(1);
  await expect(avatars(alice.page).first()).toHaveText("👩‍💻");
});

test("a remote insert before an idle caret keeps that caret after its text", async ({
  alice,
  bob,
}) => {
  test.slow();
  await named(alice, "Alma");
  const link = await sharePilot(alice);
  await named(bob, "Bea");
  const bobPage = await joinPilot(bob, link);
  await expect(connection(alice.page)).toHaveText("2 in room", { timeout: 20_000 });

  const line = (page: Page) =>
    paragraphs(page).filter({ hasText: "climbs the stairs." }).locator(".paragraph-editor");
  await line(bobPage).click();
  await bobPage.keyboard.press("End");
  const caret = alice.page.getByLabel("Bea's cursor");
  await expect(caret).toBeVisible();

  await line(alice.page).click();
  await alice.page.keyboard.press("Home");
  await alice.page.keyboard.type("Slowly, ");
  await expect.poll(() => texts(bobPage)).toContain("Slowly, Mara climbs the stairs.");

  /** The horizontal position just after the paragraph's last character in Alice's view. */
  const textEnd = () =>
    line(alice.page).evaluate((editor) => {
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT, (node) =>
        node.parentElement?.closest(".remote-caret")
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
      );
      let last: Text | null = null;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) last = node as Text;
      if (!last) return Number.NaN;
      const range = document.createRange();
      range.setStart(last, last.length);
      return range.getBoundingClientRect().left;
    });
  await expect
    .poll(async () => Math.abs(((await caret.boundingBox())?.x ?? 0) - (await textEnd())))
    .toBeLessThan(3);
});
