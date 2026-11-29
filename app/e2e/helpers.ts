import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";

export type FdxParagraph = { type: string; text: string; uuid?: string };

export const paragraphs = (page: Page) => page.locator(".paragraph[data-paragraph-id]");

/** Opens the app on a fresh local draft and waits for the editor to render. */
export async function openFreshDraft(page: Page) {
  await page.goto("/");
  await expect(paragraphs(page).first()).toBeVisible();
  await expect(page.getByLabel("Screenplay title")).not.toHaveValue("Opening local draft…");
}

/** Builds a Final Draft document from paragraphs, or wraps raw XML in `<Content>`. */
export function fdxDocument(content: FdxParagraph[] | string) {
  const body =
    typeof content === "string"
      ? content
      : content
          .map(
            ({ type, text, uuid }) =>
              `<Paragraph Type="${type}"${uuid ? ` UUID="${uuid}"` : ""}><Text>${text}</Text></Paragraph>`,
          )
          .join("\n    ");
  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<FinalDraft DocumentType="Script" Version="3">
  <Content>
    ${body}
  </Content>
</FinalDraft>
`;
}

/** Imports a file through the toolbar's hidden file input, as the Import FDX button does. */
export async function importFdx(page: Page, name: string, contents: string) {
  await page
    .locator('input[type="file"][accept*=".fdx"]')
    .setInputFiles({ name, mimeType: "application/xml", buffer: Buffer.from(contents) });
}

/** Exports through the document menu and returns the suggested filename and file contents. */
export async function exportFdx(page: Page) {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Document menu" }).click();
  await page.getByRole("menuitem", { name: "Export Final Draft" }).click();
  const file = await download;
  const path = await file.path();
  return { filename: file.suggestedFilename(), xml: await readFile(path, "utf8") };
}

/** Reads the `Type` and concatenated text of every exported paragraph. */
export function readFdxParagraphs(page: Page, xml: string) {
  return page.evaluate((source) => {
    const document = new DOMParser().parseFromString(source, "application/xml");
    if (document.querySelector("parsererror")) throw new Error("Exported FDX is not valid XML");
    return Array.from(document.querySelectorAll("Content > Paragraph")).map((element) => ({
      type: element.getAttribute("Type") || "",
      text: Array.from(element.querySelectorAll(":scope > Text"))
        .map((text) => text.textContent || "")
        .join(""),
    }));
  }, xml);
}

/** Returns the rendered paragraphs as `{ type, text }`, reading the type from the class name. */
export function renderedParagraphs(page: Page) {
  return paragraphs(page).evaluateAll((elements) =>
    elements.map((element) => ({
      type:
        Array.from(element.classList)
          .find((name) => name.startsWith("paragraph-") && name !== "paragraph-editor")
          ?.slice("paragraph-".length) || "",
      text: element.querySelector(".paragraph-editor")?.textContent || "",
    })),
  );
}
