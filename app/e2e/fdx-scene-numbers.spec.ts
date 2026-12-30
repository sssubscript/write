import { expect, type Page, test } from "@playwright/test";
import { exportFdx, fdxDocument, importFdx, openFreshDraft } from "./helpers";

// #455: Final Draft's `Number` on scene headings, including locked A-numbers.
const numberedScript = fdxDocument(`
<Paragraph Number="12" Type="Scene Heading"><Text>INT. DEPOT - DAY</Text></Paragraph>
<Paragraph Type="Action"><Text>Trains idle.</Text></Paragraph>
<Paragraph Number="12A" Type="Scene Heading"><Text>INT. STATION - NIGHT</Text></Paragraph>
<Paragraph Type="Action"><Text>A whistle.</Text></Paragraph>
<Paragraph Number="13" Type="Scene Heading"><Text>EXT. PLATFORM - NIGHT</Text></Paragraph>
<Paragraph Type="Action"><Text>Rain.</Text></Paragraph>`);

/** The Scenes list's numbers; importing switches to the Scripts tab, so this shows Scenes first. */
async function sceneListNumbers(page: Page) {
  const scenesTab = page.getByRole("tab", { name: /Scenes/ });
  if ((await scenesTab.getAttribute("aria-selected")) !== "true") await scenesTab.click();
  return page
    .getByRole("navigation", { name: "Scenes" })
    .locator("button[data-scene-id] > span")
    .allTextContents();
}

const marginNumbers = (page: Page) =>
  page
    .locator(".paragraph-scene-heading")
    .evaluateAll((headings) =>
      headings.map((heading) =>
        Array.from(heading.querySelectorAll(".scene-number"), (node) => node.textContent),
      ),
    );

/** Every exported paragraph's `Number` attribute, or null, in order. */
const exportedNumbers = (page: Page, xml: string) =>
  page.evaluate((source) => {
    const document = new DOMParser().parseFromString(source, "application/xml");
    return Array.from(
      document.querySelectorAll("FinalDraft > Content > Paragraph"),
      (paragraph) => [paragraph.getAttribute("Type"), paragraph.getAttribute("Number")],
    );
  }, xml);

test.describe("FDX scene numbers", () => {
  test.beforeEach(async ({ page }) => {
    await openFreshDraft(page);
  });

  test("round-trips imported scene numbers and leaves new scenes unnumbered", async ({ page }) => {
    await importFdx(page, "Numbered.fdx", numberedScript);
    await expect.poll(() => sceneListNumbers(page)).toEqual(["12", "12A", "13"]);
    await expect
      .poll(() => marginNumbers(page))
      .toEqual([
        ["12", "12"],
        ["12A", "12A"],
        ["13", "13"],
      ]);
    await expect(page.locator(".scene-number--right").first()).toBeVisible();

    // A scene added in Write between 12 and 12A does not renumber the imported ones.
    await page.getByText("Trains idle.").click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("INT. NEW ROOM - DAY");
    await page
      .getByRole("combobox", { name: "Element type for action paragraph" })
      .nth(1)
      .selectOption("scene-heading");
    await expect.poll(() => sceneListNumbers(page)).toEqual(["12", "", "12A", "13"]);

    const exported = await exportFdx(page);
    expect(await exportedNumbers(page, exported.xml)).toEqual([
      ["Scene Heading", "12"],
      ["Action", null],
      ["Scene Heading", null],
      ["Scene Heading", "12A"],
      ["Action", null],
      ["Scene Heading", "13"],
      ["Action", null],
    ]);

    await importFdx(page, "Reimported.fdx", exported.xml);
    // The exported title page names the re-imported script, so wait for it as a third script.
    await expect(page.getByRole("tab", { name: /Scripts\s*3/ })).toBeVisible();
    await expect(page.getByLabel("Screenplay title")).toHaveValue("Numbered");
    await expect.poll(() => sceneListNumbers(page)).toEqual(["12", "", "12A", "13"]);
  });
});
