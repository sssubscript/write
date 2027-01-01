import { expect, type Page } from "@playwright/test";
import {
  moveCaretInParagraph,
  openFreshDraft,
  paragraphs,
  renderedParagraphs,
  selectAcrossParagraphs,
  typeParagraphs,
} from "./helpers";
import { closeShareDialog, connection, join, share, test } from "./writers";

const texts = async (page: Page) => (await renderedParagraphs(page)).map(({ text }) => text);
const editor = (page: Page, index: number) => page.locator(".paragraph-editor").nth(index);

/** Every styled span in the script as `{ paragraph, text, style }`, style being `data-text-style`. */
const styledRuns = (page: Page) =>
  page.locator(".paragraph-editor").evaluateAll((editors) =>
    editors.flatMap((element, paragraph) =>
      Array.from(element.querySelectorAll<HTMLElement>("[data-text-style]")).map((span) => ({
        paragraph,
        text: span.textContent,
        style: span.dataset.textStyle,
      })),
    ),
  );

/** Whether the focused caret sits in a paragraph editor. */
const caretInEditor = (page: Page) =>
  page.evaluate(() => {
    const anchor = window.getSelection()?.anchorNode;
    const element = anchor instanceof Element ? anchor : anchor?.parentElement;
    const editorElement = element?.closest(".paragraph-editor");
    return !!editorElement && !!document.activeElement?.contains(editorElement);
  });

const SCRIPT = ["INT. LIGHTHOUSE - NIGHT", "Mara climbs the stairs slowly."];

test("a writer keeps typing while another bolds and italicises, and both converge", async ({
  alice,
  bob,
}) => {
  await openFreshDraft(alice.page);
  await typeParagraphs(alice.page, SCRIPT);
  const link = await share(alice.page);
  await closeShareDialog(alice.page);
  const bobPage = await join(bob, link);
  await expect.poll(() => texts(bobPage)).toEqual(SCRIPT);
  await expect(connection(alice.page)).toHaveText("2 in room");
  await expect(connection(bobPage)).toHaveText("2 in room");

  // Bob types inside the action, after "stairs", while Alice bolds the heading's "INT." and
  // italicises "climbs" earlier in Bob's paragraph, so her ranges stay put as his text arrives.
  await editor(bobPage, 1).click();
  await moveCaretInParagraph(bobPage, "start");
  const stairsEnd = SCRIPT[1].indexOf(" slowly");
  for (let step = 0; step < stairsEnd; step++) await bobPage.keyboard.press("ArrowRight");
  const typing = bobPage.keyboard.type(" quietly and carefully", { delay: 40 });

  await selectAcrossParagraphs(alice.page, [0, 0], [0, 4]);
  await alice.page.keyboard.press("ControlOrMeta+b");
  await selectAcrossParagraphs(alice.page, [1, 5], [1, 11]);
  await alice.page.keyboard.press("ControlOrMeta+i");
  await typing;

  const expectedTexts = [SCRIPT[0], "Mara climbs the stairs quietly and carefully slowly."];
  const expectedRuns = [
    { paragraph: 0, text: "INT.", style: "bold" },
    { paragraph: 1, text: "climbs", style: "italic" },
  ];
  for (const page of [alice.page, bobPage]) {
    await expect.poll(() => texts(page)).toEqual(expectedTexts);
    await expect.poll(() => styledRuns(page)).toEqual(expectedRuns);
  }

  // Bob's caret stayed in the editor, right after his text.
  expect(await caretInEditor(bobPage)).toBe(true);
  await bobPage.keyboard.type("!");
  const afterKey = "Mara climbs the stairs quietly and carefully! slowly.";
  await expect.poll(() => texts(bobPage)).toEqual([SCRIPT[0], afterKey]);
  await expect.poll(() => texts(alice.page)).toEqual([SCRIPT[0], afterKey]);

  await bobPage.waitForTimeout(600);
  await bobPage.reload();
  await expect(paragraphs(bobPage).first()).toBeVisible();
  await expect.poll(() => texts(bobPage)).toEqual([SCRIPT[0], afterKey]);
  await expect.poll(() => styledRuns(bobPage)).toEqual(expectedRuns);
});
