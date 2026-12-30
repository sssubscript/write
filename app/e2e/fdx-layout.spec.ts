import { expect, test } from "@playwright/test";
import { exportFdx, fdxDocument, importFdx, openFreshDraft, paragraphs } from "./helpers";

// #460: Final Draft's forced page breaks and paragraph alignment survive import and export.
const layoutDocument =
  fdxDocument(`<Paragraph Type="Scene Heading"><Text>INT. LAB - DAY</Text></Paragraph>
    <Paragraph Type="Action"><Text>Segment one ends.</Text></Paragraph>
    <Paragraph StartsNewPage="Yes" Type="General"><Text>Segment 2 - Beta Decay</Text></Paragraph>
    <Paragraph Alignment="Center" Type="Action"><Text>THE END</Text></Paragraph>`);

const pageTexts = (page: import("@playwright/test").Page) =>
  page
    .locator(".screenplay-page")
    .evaluateAll((pages) =>
      pages.map((element) =>
        Array.from(element.querySelectorAll(".paragraph-editor")).map(
          (editor) => editor.textContent || "",
        ),
      ),
    );

test.describe("FDX page breaks and alignment", () => {
  test.beforeEach(async ({ page }) => {
    await openFreshDraft(page);
  });

  test("starts a forced page break on a new page and centers aligned text", async ({ page }) => {
    await importFdx(page, "Segments.fdx", layoutDocument);
    await expect(paragraphs(page)).toHaveCount(4);

    await expect
      .poll(() => pageTexts(page))
      .toEqual([
        ["INT. LAB - DAY", "Segment one ends."],
        ["Segment 2 - Beta Decay", "THE END"],
      ]);
    const end = paragraphs(page).filter({ hasText: "THE END" }).locator(".paragraph-editor");
    await expect(end).toHaveCSS("text-align", "center");
    const action = paragraphs(page).filter({ hasText: "Segment one" }).locator(".paragraph-editor");
    await expect(action).toHaveCSS("text-align", "start");

    // The layout is part of the saved document, not only the import.
    await page.reload();
    await expect.poll(() => pageTexts(page)).toHaveLength(2);
    await expect(end).toHaveCSS("text-align", "center");
  });

  test("exports forced page breaks and alignment", async ({ page }) => {
    await importFdx(page, "Segments.fdx", layoutDocument);
    await expect(paragraphs(page)).toHaveCount(4);

    const { xml } = await exportFdx(page);
    expect(xml).toMatch(/<Paragraph StartsNewPage="Yes" Type="General"[^>]*><Text>Segment 2/);
    expect(xml).toMatch(/<Paragraph Alignment="Center" Type="Action"[^>]*><Text>THE END/);
    expect(xml).toMatch(/<Paragraph Type="Action"[^>]*><Text>Segment one ends\./);
  });
});
