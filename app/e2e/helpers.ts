import { readFile } from "node:fs/promises";
import { expect, type Locator, type Page } from "@playwright/test";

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
export async function importFdx(page: Page, name: string, contents: string | Buffer) {
  const buffer = typeof contents === "string" ? Buffer.from(contents) : contents;
  await page
    .locator('input[type="file"][accept*=".fdx"]')
    .setInputFiles({ name, mimeType: "application/xml", buffer });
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
    return Array.from(document.querySelectorAll("FinalDraft > Content > Paragraph")).map(
      (element) => ({
        type: element.getAttribute("Type") || "",
        text: Array.from(element.querySelectorAll(":scope > Text"))
          .map((text) => text.textContent || "")
          .join(""),
      }),
    );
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

/** Checks the rendered paragraphs, then waits past the edit commit debounce, reloads, and checks the saved ones. */
export async function expectParagraphsSaved(
  page: Page,
  expected: { type: string; text: string }[],
) {
  await expect.poll(() => renderedParagraphs(page)).toEqual(expected);
  await page.waitForTimeout(600);
  await page.reload();
  await expect(paragraphs(page).first()).toBeVisible();
  await expect.poll(() => renderedParagraphs(page)).toEqual(expected);
}

/** Types paragraphs into a fresh draft, pressing Enter between them. */
export async function typeParagraphs(page: Page, texts: string[]) {
  await page.locator(".paragraph-editor").first().click();
  for (const [index, text] of texts.entries()) {
    if (index > 0) await page.keyboard.press("Enter");
    await page.keyboard.type(text);
  }
  await expect.poll(async () => (await renderedParagraphs(page)).length).toBe(texts.length);
}

/**
 * Selects from `start` to `end`, each `[paragraphIndex, textOffset]`, with a DOM range over the
 * text nodes of the `.paragraph-editor` elements, as a mouse drag across paragraphs would.
 */
export async function selectAcrossParagraphs(
  page: Page,
  start: [number, number],
  end: [number, number],
) {
  await page.evaluate(
    ([startPoint, endPoint]) => {
      const editors = Array.from(document.querySelectorAll<HTMLElement>(".paragraph-editor"));
      const pointIn = ([index, offset]: [number, number]) => {
        const editor = editors[index];
        const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
        let remaining = offset;
        let last: Text | null = null;
        for (
          let node = walker.nextNode() as Text | null;
          node;
          node = walker.nextNode() as Text | null
        ) {
          if (remaining <= node.length) return { node, offset: remaining };
          remaining -= node.length;
          last = node;
        }
        if (last) return { node: last, offset: last.length };
        return { node: editor, offset: 0 };
      };
      const from = pointIn(startPoint);
      const to = pointIn(endPoint);
      editors[startPoint[0]].closest<HTMLElement>("[contenteditable='true']")?.focus();
      const range = document.createRange();
      range.setStart(from.node, from.offset);
      range.setEnd(to.node, to.offset);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    },
    [start, end] as const,
  );
}

/**
 * Moves the caret to the start or end of the paragraph editor that holds it, through the DOM
 * selection. Pressing `Home`/`End` does not move the caret in Chromium on macOS, where those
 * keys scroll the page instead.
 */
export async function moveCaretInParagraph(page: Page, edge: "start" | "end") {
  await page.evaluate((toEnd) => {
    const selection = window.getSelection();
    const anchor = selection?.anchorNode;
    const element = anchor instanceof Element ? anchor : anchor?.parentElement;
    const editor = element?.closest(".paragraph-editor");
    if (!selection || !editor) throw new Error("The caret is not in a paragraph editor");
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(!toEnd);
    selection.removeAllRanges();
    selection.addRange(range);
  }, edge === "end");
}

/** Puts `items` (MIME type → text) on the system clipboard. */
export const writeClipboard = (page: Page, items: Record<string, string>) =>
  page.evaluate(async (entries) => {
    const blobs = Object.fromEntries(
      Object.entries(entries).map(([type, text]) => [type, new Blob([text], { type })]),
    );
    await navigator.clipboard.write([new ClipboardItem(blobs)]);
  }, items);

/** Reads the system clipboard's plain text and HTML. */
export const readClipboard = (page: Page) =>
  page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const read = async (type: string) =>
      item.types.includes(type) ? (await item.getType(type)).text() : "";
    return { text: await read("text/plain"), html: await read("text/html") };
  });

/** Saves a manual version through the Save signed version dialog. */
export async function saveWithMessage(page: Page, message: string) {
  await page.getByRole("button", { name: "Save signed version" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("What changed?").fill(message);
  await dialog.getByRole("button", { name: "Save version" }).click();
  await expect(dialog).toBeHidden();
}

/** Adds a note on the first three characters of a paragraph, the first by default, in Annotate mode. */
export async function addNote(page: Page, body: string, paragraphIndex = 0) {
  const modes = page.getByRole("tablist", { name: "Mode" });
  await modes.getByRole("tab", { name: "Annotate" }).click();
  await page
    .locator(".annotation-selectable")
    .nth(paragraphIndex)
    .evaluate((root) => {
      const range = document.createRange();
      range.setStart(root.firstChild as Node, 0);
      range.setEnd(root.firstChild as Node, 3);
      const selection = window.getSelection() as Selection;
      selection.removeAllRanges();
      selection.addRange(range);
      root.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    });
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Add context for collaborators…").fill(body);
  await dialog.getByRole("button", { name: "Sign and add" }).click();
  await expect(dialog).toBeHidden();
  await modes.getByRole("tab", { name: "Write" }).click();
}

export type SignedEntry = {
  payload: Record<string, unknown>;
  author: { id: string; name: string; [key: string]: unknown };
  signature: string;
  algorithm: string;
};

export type SignedArchive = {
  schema: string;
  exportedAt: string;
  owner: unknown;
  title: string;
  logline: string;
  genres: string[];
  paragraphs: { id: string; type: string; text: string }[];
  annotations: SignedEntry[];
  operations: SignedEntry[];
  checkpoints: SignedEntry[];
};

/** Exports the signed archive through the document menu and returns its filename, text, and JSON. */
export async function exportArchive(page: Page) {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Document menu" }).click();
  await page.getByRole("menuitem", { name: "Export signed archive" }).click();
  const file = await download;
  const text = await readFile(await file.path(), "utf8");
  return { filename: file.suggestedFilename(), text, archive: JSON.parse(text) as SignedArchive };
}

/**
 * Runs the app's own `verify()` from the Vite dev server over each signed entry. Entries signed with
 * an account need the provider's `idpConfigUrl`.
 */
export function verifyEntries(page: Page, entries: SignedEntry[], idpConfigUrl?: string) {
  return page.evaluate(
    async ({ signed, config }) => {
      const modulePath = "/src/lib/identity_verify.ts";
      const { verify } = await import(/* @vite-ignore */ modulePath);
      return Promise.all(signed.map((entry: unknown) => verify(entry, config) as Promise<boolean>));
    },
    { signed: entries, config: { idpConfigUrl } },
  );
}

/** Computes the app's base64url SHA-256 digest of a value, as signed edit operations record it. */
export function digestText(page: Page, value: string) {
  return page.evaluate(async (text) => {
    const modulePath = "/src/lib/identity_encoding.ts";
    const { digest } = await import(/* @vite-ignore */ modulePath);
    return digest(text) as Promise<string>;
  }, value);
}

/**
 * Selects text in the Annotate view with a DOM Range spanning one or more paragraphs, then
 * fires a bubbling mouseup so the page runs its cross-element selection handler.
 */
export async function selectAnnotatable(
  page: Page,
  from: { paragraph: number; offset: number },
  to: { paragraph: number; offset: number },
) {
  await page.evaluate(
    ([start, end]) => {
      const roots = [...document.querySelectorAll<HTMLElement>(".annotation-selectable")];
      const position = (root: HTMLElement, offset: number): [Node, number] => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let remaining = offset;
        let node = walker.nextNode();
        while (node) {
          const length = node.textContent?.length || 0;
          if (remaining <= length) return [node, remaining];
          remaining -= length;
          node = walker.nextNode();
        }
        throw new Error(`Offset ${offset} is outside the paragraph`);
      };
      const range = document.createRange();
      range.setStart(...position(roots[start.paragraph], start.offset));
      range.setEnd(...position(roots[end.paragraph], end.offset));
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      roots[end.paragraph].dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    },
    [from, to],
  );
}

/**
 * Drives the scene list's native drag and drop with synthetic events sharing one DataTransfer,
 * since Playwright's mouse does not start an HTML5 drag. The drop lands on the top or bottom
 * half of `target`. `beforeDrop` runs between the dragover and the drop.
 */
export async function dragScene(
  page: Page,
  source: Locator,
  target: Locator,
  half: "top" | "bottom",
  beforeDrop?: () => Promise<void>,
) {
  const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
  const box = await target.boundingBox();
  if (!box) throw new Error("The drop target is not visible");
  const point = {
    clientX: box.x + box.width / 2,
    clientY: box.y + (half === "top" ? box.height * 0.25 : box.height * 0.75),
  };
  await source.dispatchEvent("dragstart", { dataTransfer });
  await target.dispatchEvent("dragover", { dataTransfer, ...point });
  await beforeDrop?.();
  await target.dispatchEvent("drop", { dataTransfer, ...point });
  await source.dispatchEvent("dragend", { dataTransfer });
}
