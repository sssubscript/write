import { expect, test } from "@playwright/test";
import {
  exportFdx,
  fdxDocument,
  importFdx,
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
  expect(exported.xml).toContain("Salt &amp; pepper shakers rattle.");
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
  const scenes = page.getByRole("navigation", { name: "Scenes" });
  await expect(scenes).toContainText("INT. WAREHOUSE - NIGHT");
  await expect(scenes).toContainText("EXT. LOADING DOCK - DAWN");
  await expect(page.getByRole("tab", { name: /Scenes/ })).toContainText("2");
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
