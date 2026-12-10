import { expect, test } from "@playwright/test";
import { fdxDocument, importFdx, openFreshDraft } from "./helpers";

const actionLines = Array.from({ length: 40 }, (_, index) => ({
  type: "Action",
  text: `Line ${index + 1} of the room.`,
}));

test("the phone scenes drawer closes on scene pick, outside tap, Escape, and reload", async ({
  page,
}) => {
  await openFreshDraft(page);
  await importFdx(
    page,
    "Drawer.fdx",
    fdxDocument([
      { type: "Scene Heading", text: "INT. ROOM - DAY" },
      ...actionLines,
      { type: "Scene Heading", text: "EXT. PARK - NIGHT" },
      { type: "Action", text: "Wind." },
    ]),
  );
  await expect(page.locator(".paragraph", { hasText: "EXT. PARK - NIGHT" })).toBeAttached();
  await page.setViewportSize({ width: 390, height: 844 });

  const shell = page.locator(".app-shell");
  const showPanel = page.getByRole("button", { name: "Show left panel" });
  const scenes = page.getByRole("navigation", { name: "Scenes" });
  await expect(shell).toHaveClass(/is-scenes-collapsed/);

  await showPanel.click();
  await expect(shell).not.toHaveClass(/is-scenes-collapsed/);
  await page.getByRole("tab", { name: /Scenes/ }).click();
  await scenes.getByRole("button", { name: /EXT\. PARK - NIGHT/ }).click();
  await expect(shell).toHaveClass(/is-scenes-collapsed/);
  await expect(page.locator(".paragraph", { hasText: "EXT. PARK - NIGHT" })).toBeInViewport();

  await showPanel.click();
  await expect(shell).not.toHaveClass(/is-scenes-collapsed/);
  await page.mouse.click(330, 500);
  await expect(shell).toHaveClass(/is-scenes-collapsed/);

  await showPanel.click();
  await expect(shell).not.toHaveClass(/is-scenes-collapsed/);
  await page.keyboard.press("Escape");
  await expect(shell).toHaveClass(/is-scenes-collapsed/);

  await showPanel.click();
  await expect(shell).not.toHaveClass(/is-scenes-collapsed/);
  await page.reload();
  await expect(page.locator(".paragraph", { hasText: "EXT. PARK - NIGHT" })).toBeAttached();
  await expect(shell).toHaveClass(/is-scenes-collapsed/);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.reload();
  await expect(page.locator(".scene-panel")).toBeVisible();
  await expect(shell).not.toHaveClass(/is-scenes-collapsed/);
});
