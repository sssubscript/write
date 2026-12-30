import { expect, type Page, test } from "@playwright/test";
import { exportFdx, fdxDocument, importFdx, openFreshDraft, paragraphs } from "./helpers";

const pages = (page: Page) => page.locator("section.screenplay-page[data-page-number]");

// #459: Final Draft locks pages for production; each locked page starts where it was locked
// and keeps its number, and the locks survive export.
const lockedScript =
  fdxDocument(`<Paragraph Type="Scene Heading"><Text>INT. ROOM - DAY</Text></Paragraph>
    <Paragraph Type="Action"><Text>Rain on the window.</Text></Paragraph>
    <Paragraph Type="Scene Heading"><Text>EXT. STREET - NIGHT</Text></Paragraph>
    <Paragraph Type="Action"><Text>A car waits.</Text></Paragraph>`).replace(
    "</FinalDraft>",
    `<LockedPages>
    <LockedPage LevelIndex="0" LockLevel="0" PageNumber="12" Position="0"/>
    <LockedPage LevelIndex="1" LockLevel="0" PageNumber="12A" Position="36"/>
  </LockedPages>
</FinalDraft>`,
  );

test("shows and exports Final Draft locked page numbers", async ({ page }) => {
  await openFreshDraft(page);
  await importFdx(page, "Locked.fdx", lockedScript);
  await expect(paragraphs(page)).toHaveCount(4);

  await expect(pages(page)).toHaveCount(2);
  await expect(pages(page).nth(0).locator(".page-number")).toHaveText("12.");
  await expect(pages(page).nth(1).locator(".page-number")).toHaveText("12A.");
  await expect(pages(page).nth(1).locator(".paragraph").first()).toContainText(
    "EXT. STREET - NIGHT",
  );

  const { xml } = await exportFdx(page);
  expect(xml).toContain(`PageNumber="12" Position="0"`);
  expect(xml).toContain(`PageNumber="12A" Position="36"`);
});
