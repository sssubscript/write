import { describe, expect, it } from "vitest";
import { parseFdx, parseFdxDocument, serializeFdx } from "./fdx";
import { parseStoredTitlePage, splitTitlePage, storedTitlePage } from "./fdx_title_page";

const richard = `<?xml version="1.0" encoding="UTF-8"?>
<FinalDraft DocumentType="Script" Version="5">
  <Content>
    <Paragraph Type="Scene Heading"><Text>EXT. LONDON - A STREET</Text></Paragraph>
    <Paragraph Type="Action"><Text>Enter Richard, Duke of Gloucester, solus.</Text></Paragraph>
  </Content>
  <TitlePage><Content>
    <Paragraph Alignment="Center" Type="Text"><Text></Text></Paragraph>
    <Paragraph Alignment="Center" Type="Text"><Text>The Tragedy of</Text></Paragraph>
    <Paragraph Alignment="Center" Type="Text"><Text>King Richard </Text><Text Style="Bold">the Third</Text></Paragraph>
    <Paragraph Alignment="Center" Type="Text"><Text>by</Text></Paragraph>
    <Paragraph Alignment="Center" Type="Text"><Text>William Shakespeare</Text></Paragraph>
    <Paragraph Type="Text"><Text></Text></Paragraph>
    <Paragraph Alignment="Left" Type="Text"><Text>Globe Theatre &amp; Co.
Bankside</Text></Paragraph>
  </Content></TitlePage>
</FinalDraft>`;

const kept = [
  { text: "by", alignment: "Center" },
  { text: "William Shakespeare", alignment: "Center" },
  { text: "" },
  { text: "Globe Theatre & Co.\nBankside", alignment: "Left" },
];

describe("FDX title page import", () => {
  it("reads the title and keeps the rest of the title page", () => {
    const { title, titlePage, paragraphs } = parseFdxDocument(richard);
    expect(title).toBe("The Tragedy of King Richard the Third");
    expect(titlePage).toEqual(kept);
    expect(paragraphs.map(({ text }) => text)).toEqual([
      "EXT. LONDON - A STREET",
      "Enter Richard, Duke of Gloucester, solus.",
    ]);
  });

  it("keeps title page text out of the script body", () => {
    const text = parseFdx(richard)
      .map((paragraph) => paragraph.text)
      .join("\n");
    expect(text).not.toContain("Shakespeare");
    expect(text).not.toContain("Tragedy");
  });

  it("names no title when a file has no title page", () => {
    const xml = `<FinalDraft><Content><Paragraph Type="Action"><Text>Rain.</Text></Paragraph></Content></FinalDraft>`;
    expect(parseFdxDocument(xml)).toMatchObject({ title: null, titlePage: [] });
  });

  it("stops the title at a blank line or a credit", () => {
    const center = (text: string) => ({ text, alignment: "Center" });
    expect(
      splitTitlePage([center("NIGHT SHIFT"), { text: "", alignment: "Center" }, center("Ana")]),
    ).toEqual({ title: "NIGHT SHIFT", lines: [{ text: "", alignment: "Center" }, center("Ana")] });
    expect(splitTitlePage([center("NIGHT SHIFT"), center("Written by"), center("Ana")])).toEqual({
      title: "NIGHT SHIFT",
      lines: [center("Written by"), center("Ana")],
    });
    expect(splitTitlePage([center("Screenplay by Ana")]).title).toBeNull();
  });

  it("names no title when the title page has no centered text before its credits", () => {
    const lines = [{ text: "Draft 3", alignment: "Right" }, { text: "Ana" }];
    expect(splitTitlePage(lines)).toEqual({ title: null, lines });
  });
});

describe("FDX title page export", () => {
  it("writes the title centered on top, then the kept title page", () => {
    const xml = serializeFdx([{ id: "a", type: "action", text: "Rain." }], {
      title: "Night & Day",
      lines: [{ text: "by", alignment: "Center" }, { text: "Ana" }],
    });
    const titlePage = new DOMParser()
      .parseFromString(xml, "application/xml")
      .querySelector("FinalDraft > TitlePage > Content");
    expect(
      Array.from(titlePage?.children ?? []).map((paragraph) => [
        paragraph.getAttribute("Alignment"),
        paragraph.getAttribute("Type"),
        paragraph.textContent,
      ]),
    ).toEqual([
      ["Center", "Text", "Night & Day"],
      ["Center", "Text", "by"],
      [null, "Text", "Ana"],
    ]);
  });

  it("leaves out an unnamed script's placeholder title", () => {
    const paragraphs = [{ id: "a", type: "action" as const, text: "Rain." }];
    expect(serializeFdx(paragraphs, { title: "Untitled screenplay", lines: [] })).not.toContain(
      "TitlePage",
    );
    const exported = serializeFdx(paragraphs, {
      title: "Untitled screenplay",
      lines: [{ text: "by Ana", alignment: "Center" }],
    });
    expect(exported).not.toContain("Untitled screenplay");
    expect(parseFdxDocument(exported)).toMatchObject({
      title: null,
      titlePage: [{ text: "by Ana", alignment: "Center" }],
    });
  });

  it("writes no title page when none is asked for", () => {
    expect(serializeFdx([{ id: "a", type: "action", text: "Rain." }])).not.toContain("TitlePage");
  });

  it("round-trips the title and title page through export and import", () => {
    const first = parseFdxDocument(richard);
    const exported = serializeFdx(first.paragraphs, {
      title: first.title ?? "",
      lines: first.titlePage,
    });
    const second = parseFdxDocument(exported);
    expect(second.title).toBe(first.title);
    expect(second.titlePage).toEqual(first.titlePage);
    expect(second.paragraphs.map(({ type, text }) => ({ type, text }))).toEqual(
      first.paragraphs.map(({ type, text }) => ({ type, text })),
    );
  });
});

describe("stored title page", () => {
  it("round-trips through the meta map form and ignores malformed values", () => {
    expect(parseStoredTitlePage(storedTitlePage(kept))).toEqual(kept);
    expect(parseStoredTitlePage(undefined)).toEqual([]);
    expect(parseStoredTitlePage("{")).toEqual([]);
    expect(parseStoredTitlePage(JSON.stringify({ text: "by" }))).toEqual([]);
    expect(
      parseStoredTitlePage(JSON.stringify([null, { text: 3 }, { text: "ok", alignment: 1 }])),
    ).toEqual([{ text: "ok" }]);
  });
});
