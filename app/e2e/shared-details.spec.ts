import { expect, type Page } from "@playwright/test";
import { fdxDocument, importFdx, openFreshDraft, paragraphs } from "./helpers";
import {
  historyTab,
  previewBar,
  previewVersion,
  saveWithShortcut,
  typeInParagraph,
} from "./history";
import { closeShareDialog, connection, join, share, test, type Writer } from "./writers";

/** Screenplay details (genres and logline) in a shared draft: #383. */

const detailsDialog = (page: Page) => page.getByRole("dialog", { name: "Screenplay details" });
const genreButton = (page: Page, genre: string) =>
  detailsDialog(page).getByRole("button", { name: genre, exact: true });
const loglineField = (page: Page) => detailsDialog(page).getByLabel("Logline");
const detailsButton = (page: Page) => page.getByRole("button", { name: "Edit screenplay details" });
const topBarGenres = (page: Page) => page.locator(".document-genre");
const topBarLogline = (page: Page) => page.locator(".document-logline");
const titleInput = (page: Page) => page.getByLabel("Screenplay title");

type Details = { genres: string[]; logline: string };

// The top bar hides the logline at 1400px and narrower.
const wide = (page: Page) => page.setViewportSize({ width: 1600, height: 900 });

async function openDetails(page: Page) {
  await detailsButton(page).click();
  await expect(detailsDialog(page)).toBeVisible();
}

async function clickSave(page: Page) {
  await detailsDialog(page).getByRole("button", { name: "Save details" }).click();
  await expect(detailsDialog(page)).toBeHidden();
}

/** Toggles genres in the open dialog and replaces its logline, without saving. */
async function editDetails(
  page: Page,
  { toggle = [], logline }: { toggle?: string[]; logline?: string },
) {
  for (const genre of toggle) await genreButton(page, genre).click();
  if (logline !== undefined) await loglineField(page).fill(logline);
}

/** Opens the dialog, edits it, and saves. */
async function saveDetails(page: Page, edits: { toggle?: string[]; logline?: string }) {
  await openDetails(page);
  await editDetails(page, edits);
  await clickSave(page);
}

async function expectTopBar(page: Page, { genres, logline }: Details) {
  await expect(topBarGenres(page)).toHaveText(genres);
  if (logline) await expect(topBarLogline(page)).toHaveText(logline);
  else await expect(topBarLogline(page)).toBeHidden();
}

/** Reads the top bar's genres and logline. */
async function topBar(page: Page): Promise<Details> {
  return {
    genres: await topBarGenres(page).allTextContents(),
    logline: (await topBarLogline(page).count())
      ? (await topBarLogline(page).textContent()) || ""
      : "",
  };
}

/** Waits past the edit commit debounce, reloads, and waits for the editor. */
async function reload(page: Page) {
  await page.waitForTimeout(600);
  await page.reload();
  await expect(paragraphs(page).first()).toBeVisible();
  await expect(connection(page)).toHaveText("2 in room");
}

/** Alice opens and shares a fresh draft, and Bob joins it. Returns Bob's joined tab. */
async function sharedDraft(alice: Writer, bob: Writer) {
  await wide(alice.page);
  await openFreshDraft(alice.page);
  const link = await share(alice.page);
  await closeShareDialog(alice.page);
  const bobPage = await join(bob, link);
  await wide(bobPage);
  await expect(connection(alice.page)).toHaveText("2 in room");
  await expect(connection(bobPage)).toHaveText("2 in room");
  return bobPage;
}

const L1 = "A lighthouse keeper hears a voice in the fog.";
const L2 = "L2 by Alice: the voice is her own.";

test("details Alice saves appear in Bob's top bar without a reload", async ({ alice, bob }) => {
  const bobPage = await sharedDraft(alice, bob);
  await expectTopBar(bobPage, { genres: [], logline: "" });

  await saveDetails(alice.page, { toggle: ["Drama"], logline: L1 });
  await expectTopBar(alice.page, { genres: ["Drama"], logline: L1 });
  await expectTopBar(bobPage, { genres: ["Drama"], logline: L1 });
});

// Save details writes both fields from the copy the dialog opened with: #381.
test.fixme("a no-change save keeps a collaborator's newer details", async ({ alice, bob }) => {
  const bobPage = await sharedDraft(alice, bob);
  await saveDetails(alice.page, { toggle: ["Drama"], logline: L1 });
  await expectTopBar(bobPage, { genres: ["Drama"], logline: L1 });

  await openDetails(bobPage);
  await saveDetails(alice.page, { toggle: ["Horror"], logline: L2 });
  const expected = { genres: ["Drama", "Horror"], logline: L2 };
  await expectTopBar(bobPage, expected);

  await clickSave(bobPage);
  for (const page of [alice.page, bobPage]) await expectTopBar(page, expected);
  for (const page of [alice.page, bobPage]) {
    await reload(page);
    await expectTopBar(page, expected);
  }
});

// Save details writes the field Bob didn't edit too: #381.
test.fixme("editing only the logline keeps a genre a collaborator added", async ({
  alice,
  bob,
}) => {
  const bobPage = await sharedDraft(alice, bob);
  await saveDetails(alice.page, { toggle: ["Drama"], logline: L1 });
  await expectTopBar(bobPage, { genres: ["Drama"], logline: L1 });

  await openDetails(alice.page);
  await openDetails(bobPage);
  await editDetails(alice.page, { toggle: ["Horror"] });
  await clickSave(alice.page);
  await expectTopBar(bobPage, { genres: ["Drama", "Horror"], logline: L1 });

  await editDetails(bobPage, { logline: "Bob's logline." });
  await clickSave(bobPage);
  const expected = { genres: ["Drama", "Horror"], logline: "Bob's logline." };
  for (const page of [alice.page, bobPage]) await expectTopBar(page, expected);
  for (const page of [alice.page, bobPage]) {
    await reload(page);
    await expectTopBar(page, expected);
  }
});

test("simultaneous saves converge on the same details for both writers", async ({ alice, bob }) => {
  const bobPage = await sharedDraft(alice, bob);
  await openDetails(alice.page);
  await openDetails(bobPage);
  await editDetails(alice.page, { toggle: ["Comedy"], logline: "Alice's logline." });
  await editDetails(bobPage, { toggle: ["Western", "Thriller"], logline: "Bob's logline." });

  await Promise.all([clickSave(alice.page), clickSave(bobPage)]);
  const candidates = [
    { genres: ["Comedy"], logline: "Alice's logline." },
    { genres: ["Western", "Thriller"], logline: "Bob's logline." },
  ];
  // Last save wins: both top bars settle on one writer's whole save.
  await expect
    .poll(async () => {
      const [a, b] = [await topBar(alice.page), await topBar(bobPage)];
      return JSON.stringify(a) === JSON.stringify(b) ? JSON.stringify(a) : "diverged";
    })
    .toMatch(/^\{/);
  const settled = await topBar(alice.page);
  expect(candidates.map((c) => JSON.stringify(c))).toContain(JSON.stringify(settled));

  for (const page of [alice.page, bobPage]) {
    await reload(page);
    await expectTopBar(page, settled);
  }
});

test("a History preview shows the current details, and saving from it changes the live script", async ({
  alice,
  bob,
}) => {
  const bobPage = await sharedDraft(alice, bob);
  await historyTab(alice.page).click();
  await typeInParagraph(alice.page, 0, "INT. LIGHTHOUSE - NIGHT");
  await saveWithShortcut(alice.page, "v0");
  await typeInParagraph(alice.page, 0, " - LATER");
  await saveWithShortcut(alice.page, "v1");
  await saveDetails(alice.page, { toggle: ["Drama"], logline: L1 });

  await previewVersion(alice.page, "v0");
  await expectTopBar(alice.page, { genres: ["Drama"], logline: L1 });
  // Details aren't versioned, so the dialog stays enabled and edits the live script (#382).
  await expect(detailsButton(alice.page)).toBeEnabled();
  await saveDetails(alice.page, { toggle: ["Horror"], logline: L2 });
  await expect(previewBar(alice.page)).toBeVisible();

  const expected = { genres: ["Drama", "Horror"], logline: L2 };
  await expectTopBar(alice.page, expected);
  await expectTopBar(bobPage, expected);
  await previewBar(alice.page).getByRole("button", { name: "Return to current version" }).click();
  await expect(previewBar(alice.page)).toBeHidden();
  await expectTopBar(alice.page, expected);
});

test("importing an FDX in a shared draft leaves a collaborator's dialog and details intact", async ({
  alice,
  bob,
}) => {
  const bobPage = await sharedDraft(alice, bob);
  await saveDetails(alice.page, { toggle: ["Drama"], logline: L1 });
  await expectTopBar(bobPage, { genres: ["Drama"], logline: L1 });

  await openDetails(bobPage);
  await importFdx(
    alice.page,
    "Imported.fdx",
    fdxDocument([{ type: "Action", text: "From a file." }]),
  );
  await expect(titleInput(alice.page)).toHaveValue("Imported");
  await expectTopBar(alice.page, { genres: [], logline: "" });

  await expect(detailsDialog(bobPage)).toBeVisible();
  await expect(genreButton(bobPage, "Drama")).toHaveAttribute("aria-pressed", "true");
  await expect(loglineField(bobPage)).toHaveValue(L1);
  await clickSave(bobPage);
  await expectTopBar(bobPage, { genres: ["Drama"], logline: L1 });
  await expectTopBar(alice.page, { genres: [], logline: "" });
});
