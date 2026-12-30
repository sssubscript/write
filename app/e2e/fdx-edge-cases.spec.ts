import { expect, type Page, test } from "@playwright/test";
import {
  exportFdx,
  fdxDocument,
  importFdx,
  openFreshDraft,
  paragraphs,
  readFdxParagraphs,
  renderedParagraphs,
  typeParagraphs,
  writeClipboard,
} from "./helpers";
import {
  editors,
  openDraftWithHistory,
  previewBar,
  previewVersion,
  saveWithShortcut,
  titleInput,
  typeInParagraph,
} from "./history";
import { closeShareDialog, connection, join, share, test as writers } from "./writers";

/** Imports raw bytes through the Import FDX file input, for files that are not UTF-8. */
async function importFdxBytes(page: Page, name: string, buffer: Buffer) {
  await page
    .locator('input[type="file"][accept*=".fdx"]')
    .setInputFiles({ name, mimeType: "application/xml", buffer });
}

const actionDocument = (encoding: string, text: string) =>
  `<?xml version="1.0" encoding="${encoding}"?>
<FinalDraft DocumentType="Script" Version="1"><Content><Paragraph Type="Action"><Text>${text}</Text></Paragraph></Content></FinalDraft>
`;

const texts = async (page: Page) => (await renderedParagraphs(page)).map(({ text }) => text);

test.describe("FDX import and export edge cases", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test.beforeEach(async ({ page }) => {
    await openFreshDraft(page);
  });

  // #438: control characters must not make the exported file malformed XML.
  test("exports pasted control characters as a file Write can re-import", async ({ page }) => {
    await typeParagraphs(page, ["INT. ROOM"]);
    await writeClipboard(page, { "text/plain": "A\u000BB\u0001C\u000CD" });
    await page.keyboard.press("ControlOrMeta+v");
    await expect.poll(async () => (await texts(page))[0]).toBe("INT. ROOMA\nBC\nD");
    const visible = await texts(page);

    const exported = await exportFdx(page);
    await readFdxParagraphs(page, exported.xml);

    await importFdx(page, "Reimported.fdx", exported.xml);
    await expect(page.getByRole("alert")).toBeHidden();
    await expect(titleInput(page)).toHaveValue("Reimported");
    await expect.poll(() => texts(page)).toEqual(visible);
  });

  // #439: the file is decoded in the encoding its XML declaration names.
  test("imports an ISO-8859-1 file in its declared encoding", async ({ page }) => {
    await importFdxBytes(
      page,
      "Latin1.fdx",
      Buffer.from(actionDocument("ISO-8859-1", "Café crème"), "latin1"),
    );

    await expect(titleInput(page)).toHaveValue("Latin1");
    await expect.poll(() => texts(page)).toEqual(["Café crème"]);
  });

  test("imports a UTF-16 file with a byte order mark", async ({ page }) => {
    const bom = Buffer.from([0xff, 0xfe]);
    const body = Buffer.from(actionDocument("UTF-16", "Café crème"), "utf16le");
    await importFdxBytes(page, "Utf16.fdx", Buffer.concat([bom, body]));

    await expect(titleInput(page)).toHaveValue("Utf16");
    await expect.poll(() => texts(page)).toEqual(["Café crème"]);
  });

  test("imports a UTF-8 file with a byte order mark", async ({ page }) => {
    const bom = Buffer.from([0xef, 0xbb, 0xbf]);
    const body = Buffer.from(actionDocument("UTF-8", "Café crème"), "utf8");
    await importFdxBytes(page, "Utf8.fdx", Buffer.concat([bom, body]));

    await expect(titleInput(page)).toHaveValue("Utf8");
    await expect.poll(() => texts(page)).toEqual(["Café crème"]);
  });

  // #440: nested Final Draft metadata must not fill an empty paragraph.
  test("ignores scene summaries, arc beats, and script notes in empty paragraphs", async ({
    page,
  }) => {
    await importFdx(
      page,
      "Metadata.fdx",
      fdxDocument(`<Paragraph Type="Scene Heading"><SceneProperties Length="1" Page="1" Title="Opening"><SceneArcBeats><CharacterArcBeat Name="MAYA"><Paragraph Alignment="Left"><Text>Maya learns the truth</Text></Paragraph></CharacterArcBeat></SceneArcBeats><Summary><Paragraph><Text>Scene summary here</Text></Paragraph></Summary></SceneProperties><Text></Text></Paragraph>
    <Paragraph Type="Scene Heading"><SceneProperties Length="1" Page="1" Title=""><Summary><Paragraph><Text>Second summary</Text></Paragraph></Summary></SceneProperties><Text>INT. KITCHEN - DAY</Text></Paragraph>
    <Paragraph Type="Action"><ScriptNote><Paragraph><Text>Private note</Text></Paragraph></ScriptNote></Paragraph>`),
    );

    await expect(titleInput(page)).toHaveValue("Metadata");
    await expect
      .poll(() => renderedParagraphs(page))
      .toEqual([
        { type: "scene-heading", text: "" },
        { type: "scene-heading", text: "INT. KITCHEN - DAY" },
      ]);
    await page.getByRole("tab", { name: /Scenes/ }).click();
    const scenes = page.getByRole("navigation", { name: "Scenes" });
    await expect(scenes).toContainText("INT. KITCHEN - DAY");
    // Summaries show in the Scenes sidebar (#468) and the script note becomes a Write note on the
    // last text (#457), but neither fills the script itself. Arc beats are not imported.
    for (const metadata of ["Scene summary here", "Second summary", "Private note"]) {
      await expect(page.locator(".screenplay-page")).not.toContainText(metadata);
    }
    await expect(scenes).toContainText("Scene summary here");
    await expect(page.locator(".note-card")).toContainText("Private note");
    await expect(page.locator("body")).not.toContainText("Maya learns the truth");
  });

  // #457: script notes become Write notes on import and script notes again on export.
  test("imports a script note as a Write note and exports it back", async ({ page }) => {
    await importFdx(
      page,
      "Notes.fdx",
      fdxDocument(`<Paragraph Type="Scene Heading"><Text>INT. HALL - NIGHT</Text></Paragraph>
    <Paragraph Type="Action">
      <ScriptNote><Paragraph><Text>Cut this line?</Text></Paragraph></ScriptNote>
      <Text>She waits.</Text>
    </Paragraph>`),
    );

    await expect(titleInput(page)).toHaveValue("Notes");
    await expect
      .poll(() => renderedParagraphs(page))
      .toEqual([
        { type: "scene-heading", text: "INT. HALL - NIGHT" },
        { type: "action", text: "She waits." },
      ]);
    const card = page.locator(".note-card");
    await expect(card).toHaveCount(1);
    await expect(card.locator("blockquote")).toHaveText("She waits.");
    await expect(card).toContainText("Cut this line?");
    await expect(paragraphs(page).nth(1).locator(".annotation-comment")).toHaveText("She waits.");

    const exported = await exportFdx(page);
    expect(await readFdxParagraphs(page, exported.xml)).toEqual([
      { type: "Scene Heading", text: "INT. HALL - NIGHT" },
      { type: "Action", text: "She waits." },
    ]);
    expect(exported.xml).toContain(
      "<ScriptNote><Paragraph><Text>Cut this line?</Text></Paragraph></ScriptNote><Text>She waits.</Text>",
    );

    // The export's title page names the re-imported script "Notes" too, so wait for a second one.
    await importFdx(page, "Notes again.fdx", exported.xml);
    const scripts = page.getByRole("navigation", { name: "Scripts" });
    await expect(scripts.getByRole("button", { name: "Notes" })).toHaveCount(2);
    await expect(titleInput(page)).toHaveValue("Notes");
    await expect(page.locator(".note-card")).toHaveCount(1);
    await expect(page.locator(".note-card")).toContainText("Cut this line?");
  });

  test("Export Final Draft includes characters typed within the commit debounce", async ({
    page,
  }) => {
    await typeParagraphs(page, ["INT. ROOM"]);
    await page.keyboard.type(" - NIGHT");

    const exported = await exportFdx(page);

    expect(await readFdxParagraphs(page, exported.xml)).toEqual([
      { type: "Scene Heading", text: "INT. ROOM - NIGHT" },
    ]);
  });

  test("keeps leading and trailing spaces and joins adornment runs on import", async ({ page }) => {
    await importFdx(
      page,
      "Spaces.fdx",
      fdxDocument(`<Paragraph Type="Action"><Text>  Two spaces around  </Text></Paragraph>
    <Paragraph Type="Character"><Text>MAYA</Text><Text AdornmentStyle="1"> (V.O.)</Text></Paragraph>
    <Paragraph Type="Dialogue"><Text>Hello.</Text></Paragraph>`),
    );

    await expect(titleInput(page)).toHaveValue("Spaces");
    await expect
      .poll(() => renderedParagraphs(page))
      .toEqual([
        { type: "action", text: "  Two spaces around  " },
        { type: "character", text: "MAYA (V.O.)" },
        { type: "dialogue", text: "Hello." },
      ]);
  });
});

test.describe("FDX during a History preview", () => {
  test.beforeEach(async ({ page }) => {
    await openDraftWithHistory(page);
    await typeInParagraph(page, 0, "OLD TEXT");
    await saveWithShortcut(page, "v0");
    await typeInParagraph(page, 0, " NEW");
    await expect(editors(page)).toHaveText(["OLD TEXT NEW"]);
    await previewVersion(page, "v0");
  });

  // The export saves the current text, not the previewed version (#441).
  test("Export Final Draft saves the current text, not the previewed version", async ({ page }) => {
    const exported = await exportFdx(page);

    expect(await readFdxParagraphs(page, exported.xml)).toEqual([
      { type: "Scene Heading", text: "OLD TEXT NEW" },
    ]);
  });

  test("Import FDX closes the preview and opens the imported script", async ({ page }) => {
    await importFdx(page, "From Preview.fdx", fdxDocument([{ type: "Action", text: "Imported." }]));

    await expect(previewBar(page)).toBeHidden();
    await expect(titleInput(page)).toHaveValue("From Preview");
    await expect.poll(() => texts(page)).toEqual(["Imported."]);
    await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
  });
});

const PILOT = ["INT. LIGHTHOUSE - NIGHT", "Mara climbs the stairs."];

writers(
  "importing in a shared draft leaves the room and sends nothing to the others",
  async ({ alice, bob }) => {
    await openFreshDraft(alice.page);
    await titleInput(alice.page).fill("Shared Pilot");
    await titleInput(alice.page).press("Enter");
    await typeParagraphs(alice.page, PILOT);
    const link = await share(alice.page);
    await closeShareDialog(alice.page);
    const bobPage = await join(bob, link);
    await expect(connection(bobPage)).toHaveText("2 in room");
    await expect.poll(() => texts(bobPage)).toEqual(PILOT);

    await importFdx(
      alice.page,
      "Solo.fdx",
      fdxDocument([{ type: "Action", text: "Only on Alice's device." }]),
    );

    await expect(titleInput(alice.page)).toHaveValue("Solo");
    await expect.poll(() => texts(alice.page)).toEqual(["Only on Alice's device."]);
    await expect(connection(alice.page)).toHaveText("Local only");

    // Give any stray update time to arrive before checking that none did.
    await bobPage.waitForTimeout(1_000);
    await expect(titleInput(bobPage)).toHaveValue("Shared Pilot");
    expect(await texts(bobPage)).toEqual(PILOT);
    await expect(paragraphs(bobPage).filter({ hasText: "Only on Alice's device." })).toHaveCount(0);
  },
);
