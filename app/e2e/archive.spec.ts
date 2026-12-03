import { expect, type Page, test } from "@playwright/test";
import {
  addNote,
  digestText,
  exportArchive,
  openFreshDraft,
  type SignedArchive,
  saveWithMessage,
  typeParagraphs,
  verifyEntries,
} from "./helpers";

const ARCHIVE_KEYS = [
  "schema",
  "exportedAt",
  "owner",
  "title",
  "logline",
  "genres",
  "paragraphs",
  "annotations",
  "operations",
  "checkpoints",
];

const signedEntries = (archive: SignedArchive) => [
  ...archive.operations,
  ...archive.annotations,
  ...archive.checkpoints,
];

/** Renames the screenplay through the title field, committing with Enter. */
async function renameScript(page: Page, title: string) {
  const input = page.getByLabel("Screenplay title");
  await input.fill(title);
  await input.press("Enter");
  await expect(input).toHaveValue(title);
}

test.describe("signed archive export", () => {
  test.beforeEach(async ({ page }) => {
    await openFreshDraft(page);
  });

  test("names the file after the title and writes every top-level key", async ({ page }) => {
    await renameScript(page, "My: Great/Script?");

    const { filename, archive } = await exportArchive(page);

    expect(filename).toBe("My-Great-Script.subscript");
    expect(archive.schema).toBe("org.subscript.signed-draft/v1");
    expect(Object.keys(archive).sort()).toEqual([...ARCHIVE_KEYS].sort());
    expect(archive.title).toBe("My: Great/Script?");
    expect(Number.isNaN(Date.parse(archive.exportedAt))).toBe(false);
  });

  test("includes paragraphs typed just before export, before the idle commit", async ({ page }) => {
    await page.clock.install();
    await page.reload();
    await typeParagraphs(page, ["INT. KITCHEN - NIGHT", "Rain hammers the window."]);

    const { archive } = await exportArchive(page);

    expect(archive.paragraphs.map((paragraph) => paragraph.text)).toEqual([
      "INT. KITCHEN - NIGHT",
      "Rain hammers the window.",
    ]);
    const [heading, action] = archive.paragraphs;
    const kinds = archive.operations.map((entry) => entry.payload.kind);
    expect(kinds).toContain("create");
    const insert = archive.operations.find((entry) => entry.payload.kind === "insert");
    expect(insert?.payload.paragraphId).toBe(action.id);
    // An edit records the SHA-256 digest of the paragraph's text after the edit.
    const edits = archive.operations
      .filter((entry) => entry.payload.kind === "edit")
      .map((entry) => ({ paragraphId: entry.payload.paragraphId, after: entry.payload.after }));
    expect(edits).toEqual(
      expect.arrayContaining([
        { paragraphId: heading.id, after: await digestText(page, heading.text) },
        { paragraphId: action.id, after: await digestText(page, action.text) },
      ]),
    );
    expect(archive.checkpoints).toHaveLength(0);
  });

  test("holds no private key material", async ({ page }) => {
    await typeParagraphs(page, ["INT. VAULT - DAY"]);
    await addNote(page, "Check the lock");
    await saveWithMessage(page, "First pass");

    const { text, archive } = await exportArchive(page);

    expect(signedEntries(archive).length).toBeGreaterThan(0);
    expect(text).not.toMatch(/"d"\s*:/);
  });

  test("every signature verifies and the count matches the audit stamp", async ({ page }) => {
    await typeParagraphs(page, ["INT. HALL - DAY", "Footsteps echo."]);
    await saveWithMessage(page, "Opening");

    const { archive } = await exportArchive(page);
    const entries = signedEntries(archive);

    expect(archive.operations.length).toBeGreaterThan(0);
    expect(archive.checkpoints).toHaveLength(1);
    expect(await verifyEntries(page, entries)).toEqual(entries.map(() => true));
    await expect(page.locator(".audit-stamp strong")).toHaveText(
      `${entries.length}/${entries.length} signatures verified`,
    );
  });

  // #174: a note's `replacement: undefined` is part of the signed bytes but is dropped from
  // the exported JSON, so the note and any version holding it fail verification after export.
  test.fixme("signatures on notes, and versions holding notes, verify after export", async ({
    page,
  }) => {
    await typeParagraphs(page, ["INT. HALL - DAY"]);
    await addNote(page, "Tighten this");
    await saveWithMessage(page, "Opening");

    const { archive } = await exportArchive(page);
    const entries = signedEntries(archive);

    expect(await verifyEntries(page, entries)).toEqual(entries.map(() => true));
  });

  test("carries signed notes and manual versions with their messages", async ({ page }) => {
    await typeParagraphs(page, ["INT. STUDIO - DAY"]);
    await addNote(page, "Needs a stronger verb");
    await saveWithMessage(page, "Studio rewrite");

    const { archive } = await exportArchive(page);

    expect(archive.annotations).toHaveLength(1);
    expect(archive.annotations[0].payload).toMatchObject({
      kind: "comment",
      body: "Needs a stronger verb",
      quote: "INT",
    });
    expect(archive.checkpoints).toHaveLength(1);
    expect(archive.checkpoints[0].payload).toMatchObject({
      kind: "manual",
      message: "Studio rewrite",
      version: "v0",
    });
  });

  test("detects a tampered payload", async ({ page }) => {
    await typeParagraphs(page, ["INT. LAB - NIGHT"]);
    await addNote(page, "Original note");
    await saveWithMessage(page, "Original message");

    const { archive } = await exportArchive(page);
    const tampered = [
      { ...archive.operations[0], payload: { ...archive.operations[0].payload, after: "forged" } },
      {
        ...archive.annotations[0],
        payload: { ...archive.annotations[0].payload, body: "Forged note" },
      },
      {
        ...archive.checkpoints[0],
        payload: { ...archive.checkpoints[0].payload, message: "Forged message" },
      },
    ];

    expect(await verifyEntries(page, tampered)).toEqual([false, false, false]);
  });

  // #167: signatures cover only the payload, so a relabelled author still verifies.
  test.fixme("detects a relabelled author", async ({ page }) => {
    await typeParagraphs(page, ["INT. LAB - NIGHT"]);
    await addNote(page, "Original note");

    const { archive } = await exportArchive(page);
    const relabelled = signedEntries(archive).map((entry) => ({
      ...entry,
      author: { ...entry.author, name: "Mallory" },
    }));

    expect(await verifyEntries(page, relabelled)).toEqual(relabelled.map(() => false));
  });
});
