import { expect, type Page, test } from "@playwright/test";
import {
  exportFdx,
  fdxDocument,
  importFdx,
  moveCaretInParagraph,
  openFreshDraft,
  readFdxParagraphs,
  renderedParagraphs,
} from "./helpers";

test.beforeEach(async ({ page }) => {
  await openFreshDraft(page);
});

test("round-trips styled text runs, entities, and every paragraph type", async ({ page }) => {
  const xml =
    fdxDocument(`<Paragraph Type="Scene Heading"><Text>INT. DINER - </Text><Text Style="Bold">NIGHT</Text></Paragraph>
    <Paragraph Type="Action"><Text>Salt &amp; pepper </Text><Text Style="Italic">shakers</Text><Text> rattle.</Text></Paragraph>
    <Paragraph Type="Character"><Text>MAYA</Text></Paragraph>
    <Paragraph Type="Parenthetical"><Text>(whispering)</Text></Paragraph>
    <Paragraph Type="Dialogue"><Text>Fish &amp; chips &lt;again&gt;?</Text></Paragraph>
    <Paragraph Type="Transition"><Text>CUT TO:</Text></Paragraph>
    <Paragraph Type="Shot"><Text>CLOSE ON THE MENU</Text></Paragraph>
    <Paragraph Type="General"><Text>THE END</Text></Paragraph>`);
  const expected = [
    { type: "Scene Heading", text: "INT. DINER - NIGHT" },
    { type: "Action", text: "Salt & pepper shakers rattle." },
    { type: "Character", text: "MAYA" },
    { type: "Parenthetical", text: "(whispering)" },
    { type: "Dialogue", text: "Fish & chips <again>?" },
    { type: "Transition", text: "CUT TO:" },
    { type: "Shot", text: "CLOSE ON THE MENU" },
    { type: "General", text: "THE END" },
  ];

  await importFdx(page, "Diner.fdx", xml);

  await expect
    .poll(() => renderedParagraphs(page))
    .toEqual([
      { type: "scene-heading", text: "INT. DINER - NIGHT" },
      { type: "action", text: "Salt & pepper shakers rattle." },
      { type: "character", text: "MAYA" },
      { type: "parenthetical", text: "(whispering)" },
      { type: "dialogue", text: "Fish & chips <again>?" },
      { type: "transition", text: "CUT TO:" },
      { type: "shot", text: "CLOSE ON THE MENU" },
      { type: "general", text: "THE END" },
    ]);

  const exported = await exportFdx(page);
  expect(await readFdxParagraphs(page, exported.xml)).toEqual(expected);
  expect(exported.xml).toContain(
    `<Text>Salt &amp; pepper </Text><Text Style="Italic">shakers</Text><Text> rattle.</Text>`,
  );
  expect(exported.xml).toContain(`<Text>INT. DINER - </Text><Text Style="Bold">NIGHT</Text>`);
});

test("round-trips act breaks, lyrics, and Final Draft types Write doesn't support", async ({
  page,
}) => {
  const xml = fdxDocument(`<Paragraph Type="New Act"><Text>act one</Text></Paragraph>
    <Paragraph Type="Character"><Text>MAYA</Text></Paragraph>
    <Paragraph Type="Lyrics"><Text>Happy birthday to you</Text></Paragraph>
    <Paragraph Type="Cast List"><Text>MAYA, a waitress</Text></Paragraph>
    <Paragraph Type="End of Act"><Text>END OF ACT ONE</Text></Paragraph>`);

  await importFdx(page, "Acts.fdx", xml);

  await expect
    .poll(() => renderedParagraphs(page))
    .toEqual([
      { type: "new-act", text: "act one" },
      { type: "character", text: "MAYA" },
      { type: "lyrics", text: "Happy birthday to you" },
      { type: "action", text: "MAYA, a waitress" },
      { type: "end-of-act", text: "END OF ACT ONE" },
    ]);
  const actBreak = page.locator(".paragraph-new-act .paragraph-editor");
  await expect(actBreak).toHaveCSS("text-align", "center");
  await expect(actBreak).toHaveCSS("text-transform", "uppercase");
  await expect(page.locator(".paragraph-lyrics .paragraph-editor")).toHaveCSS(
    "font-style",
    "italic",
  );
  await expect(page.locator(".paragraph-action select.element-type-select")).toHaveValue(
    "fdx-imported",
  );

  const exported = await exportFdx(page);
  expect(await readFdxParagraphs(page, exported.xml)).toEqual([
    { type: "New Act", text: "act one" },
    { type: "Character", text: "MAYA" },
    { type: "Lyrics", text: "Happy birthday to you" },
    { type: "Cast List", text: "MAYA, a waitress" },
    { type: "End of Act", text: "END OF ACT ONE" },
  ]);
});

test("takes the title from the file name and updates the Scenes sidebar", async ({ page }) => {
  await importFdx(
    page,
    "Night Shift.FDX",
    fdxDocument([
      { type: "Scene Heading", text: "INT. WAREHOUSE - NIGHT" },
      { type: "Action", text: "Boxes everywhere." },
      { type: "Scene Heading", text: "EXT. LOADING DOCK - DAWN" },
    ]),
  );

  await expect(page.getByLabel("Screenplay title")).toHaveValue("Night Shift");
  // Importing opens a new script and shows the Scripts tab, so switch back to Scenes.
  await page.getByRole("tab", { name: /Scenes/ }).click();
  const scenes = page.getByRole("navigation", { name: "Scenes" });
  await expect(scenes).toContainText("INT. WAREHOUSE - NIGHT");
  await expect(scenes).toContainText("EXT. LOADING DOCK - DAWN");
  await expect(page.getByRole("tab", { name: /Scenes/ })).toContainText("2");
});

test("takes the title from the title page and exports the title page back (#454)", async ({
  page,
}) => {
  const titlePage = `<TitlePage><Content>
    <Paragraph Alignment="Center" Type="Text"><Text>The Tragedy of</Text></Paragraph>
    <Paragraph Alignment="Center" Type="Text"><Text>King Richard the Third</Text></Paragraph>
    <Paragraph Alignment="Center" Type="Text"><Text>by</Text></Paragraph>
    <Paragraph Alignment="Center" Type="Text"><Text>William Shakespeare</Text></Paragraph>
  </Content></TitlePage>`;
  const xml = fdxDocument([{ type: "Action", text: "Now is the winter." }]).replace(
    "</FinalDraft>",
    `${titlePage}</FinalDraft>`,
  );
  await importFdx(page, "richard3.fdx", xml);

  const titleInput = page.getByLabel("Screenplay title");
  await expect(titleInput).toHaveValue("The Tragedy of King Richard the Third");
  await expect
    .poll(() => renderedParagraphs(page))
    .toEqual([{ type: "action", text: "Now is the winter." }]);

  await titleInput.fill("Richard III");
  await titleInput.press("Enter");
  await expect(titleInput).toHaveValue("Richard III");

  const exported = await exportFdx(page);
  const lines = await page.evaluate(
    (source) =>
      Array.from(
        new DOMParser()
          .parseFromString(source, "application/xml")
          .querySelectorAll("FinalDraft > TitlePage > Content > Paragraph"),
      ).map((paragraph) => paragraph.textContent),
    exported.xml,
  );
  expect(lines).toEqual(["Richard III", "by", "William Shakespeare"]);
  expect(await readFdxParagraphs(page, exported.xml)).toEqual([
    { type: "Action", text: "Now is the winter." },
  ]);
});

test("shows imported scene titles and summaries in the Scenes sidebar and exports them", async ({
  page,
}) => {
  await importFdx(
    page,
    "Station.fdx",
    fdxDocument(`<Paragraph Type="Scene Heading"><SceneProperties Color="#FFFF00" Title="Arrival"><Summary><Paragraph><Text>Maya reaches the station.</Text></Paragraph></Summary></SceneProperties><Text>INT. STATION - NIGHT</Text></Paragraph>
    <Paragraph Type="Action"><Text>A train pulls in.</Text></Paragraph>
    <Paragraph Type="Scene Heading"><Text>EXT. PLATFORM - NIGHT</Text></Paragraph>`),
  );

  await page.getByRole("tab", { name: /Scenes/ }).click();
  const scenes = page.getByRole("navigation", { name: "Scenes" });
  const arrival = scenes.getByRole("button", { name: /INT\. STATION - NIGHT/ });
  await expect(arrival.locator(".scene-list-title")).toHaveText("Arrival");
  await expect(arrival.locator(".scene-list-summary")).toHaveText("Maya reaches the station.");
  const platform = scenes.getByRole("button", { name: /EXT\. PLATFORM - NIGHT/ });
  await expect(platform.locator(".scene-list-title, .scene-list-summary")).toHaveCount(0);
  await expect(page.locator(".screenplay-page").getByText("Maya reaches the station.")).toHaveCount(
    0,
  );

  const exported = await exportFdx(page);
  const properties = await page.evaluate((source) => {
    const document = new DOMParser().parseFromString(source, "application/xml");
    return Array.from(document.querySelectorAll("FinalDraft > Content > Paragraph")).map(
      (element) => {
        const scene = element.querySelector(":scope > SceneProperties");
        return {
          title: scene?.getAttribute("Title") ?? null,
          summary: scene?.querySelector(":scope > Summary")?.textContent ?? null,
        };
      },
    );
  }, exported.xml);
  expect(properties).toEqual([
    { title: "Arrival", summary: "Maya reaches the station." },
    { title: null, summary: null },
    { title: null, summary: null },
  ]);
});

for (const { title, filename } of [
  { title: "Amélie à Paris", filename: "Amélie-à-Paris.fdx" },
  { title: "東京物語", filename: "東京物語.fdx" },
  { title: "¿¡!?", filename: "screenplay.fdx" },
]) {
  test(`exports "${title}" as ${filename} (#21)`, async ({ page }) => {
    const titleInput = page.getByLabel("Screenplay title");
    await titleInput.fill(title);
    await titleInput.press("Enter");
    await expect(titleInput).toHaveValue(title);

    expect((await exportFdx(page)).filename).toBe(filename);
  });
}

test("decodes the encoding named in the XML declaration (#439)", async ({ page }) => {
  const xml = `<?xml version="1.0" encoding="windows-1252"?>
<FinalDraft DocumentType="Script" Version="1"><Content><Paragraph Type="Action"><Text>Café crème — “ok”</Text></Paragraph></Content></FinalDraft>`;
  const cp1252: Record<string, number> = { "—": 0x97, "“": 0x93, "”": 0x94 };
  const bytes = Buffer.from(Array.from(xml, (char) => cp1252[char] ?? char.charCodeAt(0)));

  await importFdx(page, "Latin.fdx", bytes);

  await expect
    .poll(() => renderedParagraphs(page))
    .toEqual([{ type: "action", text: "Café crème — “ok”" }]);
  await expect(page.getByLabel("Screenplay title")).toHaveValue("Latin");
});

for (const { name, contents, message } of [
  {
    name: "broken.fdx",
    contents: "<FinalDraft><Content><Paragraph>",
    message: "This file is not a valid Final Draft document.",
  },
  {
    name: "empty.fdx",
    contents: '<?xml version="1.0"?><FinalDraft DocumentType="Script"><Content/></FinalDraft>',
    message: "The Final Draft file contains no screenplay paragraphs.",
  },
  {
    name: "undeclared-latin1.fdx",
    contents: Buffer.from(
      '<FinalDraft DocumentType="Script"><Content><Paragraph Type="Action"><Text>Caf\xe9</Text></Paragraph></Content></FinalDraft>',
      "latin1",
    ),
    message:
      "This Final Draft file is not valid UTF-8 text. If it uses another encoding, declare it in the file's XML declaration.",
  },
]) {
  test(`shows an error and keeps the draft when importing ${name} (#19)`, async ({ page }) => {
    await importFdx(page, "Keep.fdx", fdxDocument([{ type: "Action", text: "Keep this draft." }]));
    await expect(page.getByLabel("Screenplay title")).toHaveValue("Keep");
    const before = await renderedParagraphs(page);

    await importFdx(page, name, contents);

    await expect(page.getByRole("alert")).toHaveText(message);
    await expect(page.getByLabel("Screenplay title")).toHaveValue("Keep");
    expect(await renderedParagraphs(page)).toEqual(before);
  });
}

test("importing over a non-empty draft keeps that draft (#20)", async ({ page }) => {
  const editor = page.locator(".paragraph-editor[data-paragraph-id]").first();
  await editor.click();
  await page.keyboard.type("INT. MY OWN DRAFT - DAY");
  await editor.blur();
  const titleInput = page.getByLabel("Screenplay title");
  const originalTitle = await titleInput.inputValue();

  await importFdx(page, "Imported.fdx", fdxDocument([{ type: "Action", text: "From the file." }]));

  await expect(titleInput).toHaveValue("Imported");
  await expect
    .poll(() => renderedParagraphs(page))
    .toEqual([{ type: "action", text: "From the file." }]);

  await page.getByRole("tab", { name: /Scripts/ }).click();
  const scripts = page.getByRole("navigation", { name: "Scripts" });
  await scripts.getByRole("button", { name: originalTitle }).click();
  await expect(titleInput).toHaveValue(originalTitle);
  await expect
    .poll(() => renderedParagraphs(page))
    .toEqual([{ type: "scene-heading", text: "INT. MY OWN DRAFT - DAY" }]);
});

test("imports wrapped dual dialogue as separate paragraphs (#18)", async ({ page }) => {
  await importFdx(
    page,
    "Dual.fdx",
    fdxDocument(`<Paragraph Type="Action"><Text>They speak at once.</Text></Paragraph>
    <Paragraph>
      <DualDialogue>
        <Paragraph Type="Character"><Text>ANNA</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Left side.</Text></Paragraph>
        <Paragraph Type="Character"><Text>BEN</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Right side.</Text></Paragraph>
      </DualDialogue>
    </Paragraph>`),
  );

  await expect
    .poll(() => renderedParagraphs(page))
    .toEqual([
      { type: "action", text: "They speak at once." },
      { type: "character", text: "ANNA" },
      { type: "dialogue", text: "Left side." },
      { type: "character", text: "BEN" },
      { type: "dialogue", text: "Right side." },
    ]);
});

const dualSpeeches = `<Paragraph Type="Character"><Text>ANNA</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Left side.</Text></Paragraph>
        <Paragraph Type="Character"><Text>BEN</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Right side.</Text></Paragraph>`;

const dualBlocks = (xml: string) => xml.match(/<Paragraph>\s*<DualDialogue>/g)?.length ?? 0;

async function expectSideBySide(page: Page) {
  const pair = page.locator(".dual-dialogue");
  await expect(pair).toHaveCount(1);
  const [left, right] = await Promise.all(
    ["ANNA", "BEN"].map((name) =>
      pair.locator(".paragraph-character", { hasText: name }).boundingBox(),
    ),
  );
  expect(left && right).toBeTruthy();
  if (!left || !right) return;
  expect(Math.abs(left.y - right.y)).toBeLessThan(2);
  expect(right.x).toBeGreaterThan(left.x + left.width / 2);
}

for (const [form, content] of [
  ["unwrapped", `<DualDialogue>${dualSpeeches}</DualDialogue>`],
  ["wrapped", `<Paragraph><DualDialogue>${dualSpeeches}</DualDialogue></Paragraph>`],
]) {
  test(`keeps ${form} dual dialogue side by side through export and re-import (#453)`, async ({
    page,
  }) => {
    await importFdx(
      page,
      "Dual.fdx",
      fdxDocument(`<Paragraph Type="Action"><Text>They speak at once.</Text></Paragraph>
      ${content}
      <Paragraph Type="Action"><Text>Silence.</Text></Paragraph>`),
    );
    await expectSideBySide(page);

    const exported = await exportFdx(page);
    expect(dualBlocks(exported.xml)).toBe(1);
    const block = /<DualDialogue>([\s\S]*)<\/DualDialogue>/.exec(exported.xml)?.[1] ?? "";
    expect([...block.matchAll(/<Text>([^<]*)<\/Text>/g)].map((match) => match[1])).toEqual([
      "ANNA",
      "Left side.",
      "BEN",
      "Right side.",
    ]);

    await importFdx(page, "Dual again.fdx", exported.xml);
    await expect
      .poll(() => renderedParagraphs(page))
      .toEqual([
        { type: "action", text: "They speak at once." },
        { type: "character", text: "ANNA" },
        { type: "dialogue", text: "Left side." },
        { type: "character", text: "BEN" },
        { type: "dialogue", text: "Right side." },
        { type: "action", text: "Silence." },
      ]);
    await expectSideBySide(page);
  });
}

test("breaks and makes dual dialogue from the toolstrip (#453)", async ({ page }) => {
  await importFdx(
    page,
    "Dual.fdx",
    fdxDocument(`<Paragraph Type="Action"><Text>They speak at once.</Text></Paragraph>
    <Paragraph><DualDialogue>${dualSpeeches}</DualDialogue></Paragraph>`),
  );
  await expectSideBySide(page);
  const toggle = page.getByRole("button", { name: "Dual dialogue" });
  await page.locator(".paragraph-editor", { hasText: "They speak at once." }).click();
  await expect(toggle).toBeDisabled();

  await page.locator(".paragraph-editor", { hasText: "Right side." }).click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(page.locator(".dual-dialogue")).toHaveCount(0);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  expect(dualBlocks((await exportFdx(page)).xml)).toBe(0);

  await page.locator(".paragraph-editor", { hasText: "BEN" }).click();
  await toggle.click();
  await expectSideBySide(page);
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(dualBlocks((await exportFdx(page)).xml)).toBe(1);

  // The first speech has no speech before it to stand beside.
  await toggle.click();
  await page.locator(".paragraph-editor", { hasText: "ANNA" }).click();
  await expect(toggle).toBeDisabled();
});

test("editing a paragraph with a duplicated UUID changes only that paragraph (#17)", async ({
  page,
}) => {
  const uuid = "11111111-2222-3333-4444-555555555555";
  await importFdx(
    page,
    "Dupes.fdx",
    fdxDocument([
      { type: "Action", text: "First line.", uuid },
      { type: "Action", text: "Second line.", uuid },
    ]),
  );
  await expect
    .poll(() => renderedParagraphs(page))
    .toEqual([
      { type: "action", text: "First line." },
      { type: "action", text: "Second line." },
    ]);

  const editors = page.locator(".paragraph-editor[data-paragraph-id]");
  for (const [index, suffix] of [
    [0, " One."],
    [1, " Two."],
  ] as const) {
    await editors.nth(index).click();
    await moveCaretInParagraph(page, "end");
    await page.keyboard.type(suffix);
    await editors.nth(index).blur();
  }
  const expected = [
    { type: "action", text: "First line. One." },
    { type: "action", text: "Second line. Two." },
  ];
  await expect.poll(() => renderedParagraphs(page)).toEqual(expected);

  // A reload reopens the imported script, the last one opened.
  await page.reload();
  await expect(page.getByLabel("Screenplay title")).toHaveValue("Dupes");
  await expect.poll(() => renderedParagraphs(page)).toEqual(expected);
});

test("shows revision marks and exports revision sets back", async ({ page }) => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<FinalDraft DocumentType="Script" Version="5">
  <Content>
    <Paragraph Type="Scene Heading"><Text>INT. DINER - NIGHT</Text></Paragraph>
    <Paragraph Type="Action"><Text>Maya stirs her coffee.</Text></Paragraph>
    <Paragraph Type="Character"><Text>MAYA</Text></Paragraph>
    <Paragraph Type="Dialogue"><Text>I </Text><Text RevisionID="2">changed my mind.</Text></Paragraph>
    <Paragraph Type="Action"><Text RevisionID="1">She leaves without paying.</Text></Paragraph>
  </Content>
  <Revisions ActiveSet="2">
    <Revision Color="Pink" ID="1" Mark="*" Name="Pink Rev." Style=""/>
    <Revision Color="Blue" ID="2" Mark="#" Name="Blue Rev." Style=""/>
  </Revisions>
</FinalDraft>`;

  await importFdx(page, "Diner.fdx", xml);

  const marks = page.locator(".revision-mark");
  await expect(marks).toHaveText(["#", "*"]);
  await expect(marks.first()).toHaveAttribute("title", "Blue Rev.");

  const exported = await exportFdx(page);
  expect(exported.xml).toContain('<Text>I </Text><Text RevisionID="2">changed my mind.</Text>');
  expect(exported.xml).toContain('<Text RevisionID="1">She leaves without paying.</Text>');
  expect(exported.xml).toContain('<Revisions ActiveSet="2">');
  expect(exported.xml).toContain('Color="Blue" ID="2" Mark="#" Name="Blue Rev."');
});
