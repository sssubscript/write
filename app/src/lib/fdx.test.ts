import { describe, expect, it } from "vitest";
import {
  blankParagraph,
  cycleParagraphType,
  decodeFdx,
  nextParagraphType,
  normalizeStyledRuns,
  parseFdx,
  parseStyleAttribute,
  type ScreenplayParagraph,
  serializeFdx,
  type TextStyle,
} from "./fdx";

const document = `<?xml version="1.0" encoding="UTF-8"?>
<FinalDraft DocumentType="Script" Version="3">
  <Content>
    <Paragraph Type="Scene Heading" UUID="scene-1"><Text>INT. ROOM - NIGHT</Text></Paragraph>
    <Paragraph Type="Action" UUID="action-1"><Text>One </Text><Text Style="Bold">careful</Text><Text> cut.</Text></Paragraph>
    <DualDialogue>
      <Paragraph Type="Character" UUID="ada"><Text>ADA</Text></Paragraph>
      <Paragraph Type="Dialogue" UUID="left"><Text>Left side.</Text></Paragraph>
      <Paragraph Type="Character" UUID="lin"><Text>LIN</Text></Paragraph>
      <Paragraph Type="Dialogue" UUID="right"><Text>Right side.</Text></Paragraph>
    </DualDialogue>
  </Content>
</FinalDraft>`;

describe("FDX document model", () => {
  it("imports semantic paragraphs, inline runs, and dual dialogue content", () => {
    const paragraphs = parseFdx(document);

    expect(paragraphs.map(({ type, text }) => ({ type, text }))).toEqual([
      { type: "scene-heading", text: "INT. ROOM - NIGHT" },
      { type: "action", text: "One careful cut." },
      { type: "character", text: "ADA" },
      { type: "dialogue", text: "Left side." },
      { type: "character", text: "LIN" },
      { type: "dialogue", text: "Right side." },
    ]);
  });

  it("imports dual dialogue wrapped in an untyped paragraph as separate elements", () => {
    const wrapped = `<FinalDraft DocumentType="Script" Version="5"><Content>
<Paragraph Type="Scene Heading"><Text>INT. KITCHEN - DAY</Text></Paragraph>
<Paragraph><DualDialogue>
<Paragraph Type="Character"><Text>BOB</Text></Paragraph>
<Paragraph Type="Dialogue"><Text>Hi there.</Text></Paragraph>
<Paragraph Type="Character"><Text>ALICE</Text></Paragraph>
<Paragraph Type="Dialogue"><Text>Hello!</Text></Paragraph>
</DualDialogue></Paragraph>
<Paragraph Type="Action"><Text>They hug.</Text></Paragraph>
</Content></FinalDraft>`;

    expect(parseFdx(wrapped).map(({ type, text }) => ({ type, text }))).toEqual([
      { type: "scene-heading", text: "INT. KITCHEN - DAY" },
      { type: "character", text: "BOB" },
      { type: "dialogue", text: "Hi there." },
      { type: "character", text: "ALICE" },
      { type: "dialogue", text: "Hello!" },
      { type: "action", text: "They hug." },
    ]);
  });

  it("ignores scene properties and script notes in paragraphs without text", () => {
    const metadata = `<?xml version="1.0" encoding="UTF-8"?>
<FinalDraft DocumentType="Script" Version="5"><Content>
<Paragraph Type="Scene Heading"><SceneProperties Length="1" Page="1" Title="Opening"><SceneArcBeats><CharacterArcBeat Name="MAYA"><Paragraph Alignment="Left"><Text>Maya learns the truth</Text></Paragraph></CharacterArcBeat></SceneArcBeats><Summary><Paragraph><Text>Scene summary here</Text></Paragraph></Summary></SceneProperties><Text></Text></Paragraph>
<Paragraph Type="Scene Heading"><SceneProperties Length="1" Page="1" Title=""><Summary><Paragraph><Text>Second summary</Text></Paragraph></Summary></SceneProperties><Text>INT. KITCHEN - DAY</Text></Paragraph>
<Paragraph Type="Action"><ScriptNote><Paragraph><Text>Private note</Text></Paragraph></ScriptNote></Paragraph>
<Paragraph Type="Character">
  <ScriptNote><Paragraph><Text>Another note</Text></Paragraph></ScriptNote>
</Paragraph>
<Paragraph Type="Action">Bare text<ScriptNote><Paragraph><Text>Hidden</Text></Paragraph></ScriptNote> continues.</Paragraph>
</Content></FinalDraft>`;

    expect(parseFdx(metadata).map(({ type, text }) => ({ type, text }))).toEqual([
      { type: "scene-heading", text: "" },
      { type: "scene-heading", text: "INT. KITCHEN - DAY" },
      { type: "character", text: "" },
      { type: "action", text: "Bare text continues." },
    ]);
  });

  it("exports a Final Draft document that round-trips text and element types", () => {
    const paragraphs = parseFdx(document);
    const withoutIds = (items: typeof paragraphs) =>
      items.map(({ type, text }) => ({ type, text }));
    expect(withoutIds(parseFdx(serializeFdx(paragraphs)))).toEqual(withoutIds(paragraphs));
  });

  it("exports text holding control characters as a file it can import again", () => {
    const paragraphs = [
      { id: "scene", type: "scene-heading" as const, text: "INT. ROOMA\u000BB\u0001C\u000CD" },
      {
        id: "action",
        type: "action" as const,
        text: "Tab\tkept, lone \uD800 and \uFFFF dropped 😀",
      },
    ];
    const xml = serializeFdx(paragraphs);

    expect(xml).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF\uD800]/);
    expect(parseFdx(xml).map(({ type, text }) => ({ type, text }))).toEqual([
      { type: "scene-heading", text: "INT. ROOMA\nBC\nD" },
      { type: "action", text: "Tab\tkept, lone  and  dropped 😀" },
    ]);
  });

  it("assigns unique ids even when the file repeats or omits paragraph UUIDs", () => {
    const paragraphs = parseFdx(`<FinalDraft DocumentType="Script" Version="5"><Content>
<Paragraph Type="Scene Heading"><Text>INT. KITCHEN - DAY</Text></Paragraph>
<Paragraph Type="Action" UUID="dup"><Text>Line one</Text></Paragraph>
<Paragraph Type="Action" UUID="dup"><Text>Line two same uuid</Text></Paragraph>
<Paragraph Type="Action" Id="dup"><Text>Line three same id</Text></Paragraph>
</Content></FinalDraft>`);

    expect(paragraphs.map(({ text }) => text)).toEqual([
      "INT. KITCHEN - DAY",
      "Line one",
      "Line two same uuid",
      "Line three same id",
    ]);
    const ids = paragraphs.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain("dup");
  });

  it("assigns fresh ids each time the same file is imported", () => {
    const first = parseFdx(document).map(({ id }) => id);
    const second = parseFdx(document).map(({ id }) => id);
    expect(first.filter((id) => second.includes(id))).toEqual([]);
  });

  it("rejects malformed and unrelated XML", () => {
    expect(() => parseFdx("<document />")).toThrow("valid Final Draft");
    expect(() => parseFdx("<FinalDraft>")).toThrow("valid Final Draft");
  });

  it("follows screenplay writing flow and supports cycling element types", () => {
    expect(nextParagraphType("scene-heading")).toBe("action");
    expect(nextParagraphType("character")).toBe("dialogue");
    expect(nextParagraphType("dialogue")).toBe("action");
    expect(cycleParagraphType("action")).toBe("character");
    expect(cycleParagraphType("general")).toBe("scene-heading");
    expect(cycleParagraphType("character", -1)).toBe("action");
    expect(cycleParagraphType("scene-heading", -1)).toBe("general");
  });

  it("creates an empty screenplay element without an imported document", () => {
    expect(blankParagraph()).toMatchObject({ type: "scene-heading", text: "" });
  });
});

describe("FDX byte decoding", () => {
  const script = (declaration: string) =>
    `${declaration}<FinalDraft DocumentType="Script" Version="1"><Content><Paragraph Type="Action"><Text>Café crème — “ok”</Text></Paragraph></Content></FinalDraft>`;
  const singleByte = (text: string, extra: Record<string, number> = {}) =>
    Uint8Array.from(text, (char) => extra[char] ?? char.charCodeAt(0));
  const utf16 = (text: string, littleEndian: boolean) => {
    const bytes = new Uint8Array(text.length * 2);
    const view = new DataView(bytes.buffer);
    for (let index = 0; index < text.length; index++)
      view.setUint16(index * 2, text.charCodeAt(index), littleEndian);
    return bytes;
  };
  const actionText = (bytes: Uint8Array) => parseFdx(decodeFdx(bytes))[0].text;

  it("decodes the encoding named in the XML declaration", () => {
    const latin1 = script(`<?xml version="1.0" encoding="ISO-8859-1"?>`).replace(/ — “ok”/, "");
    expect(actionText(singleByte(latin1))).toBe("Café crème");
    // Node's windows-1252 decoder maps 0x80-0x9F like Latin-1, so stick to shared letters.
    const cp1252 = script(`<?xml version='1.0' encoding='windows-1252' standalone='yes'?>`);
    expect(actionText(singleByte(cp1252.replace(/ — “ok”/, "")))).toBe("Café crème");
  });

  it("defaults to UTF-8 and lets a byte order mark override the declaration", () => {
    const encoder = new TextEncoder();
    expect(actionText(encoder.encode(script("")))).toBe("Café crème — “ok”");
    expect(actionText(encoder.encode(script(`<?xml version="1.0" encoding="UTF-8"?>`)))).toBe(
      "Café crème — “ok”",
    );
    const withBom = encoder.encode(
      `\uFEFF${script(`<?xml version="1.0" encoding="ISO-8859-1"?>`)}`,
    );
    expect(actionText(withBom)).toBe("Café crème — “ok”");
    const declared16 = script(`<?xml version="1.0" encoding="UTF-16"?>`);
    expect(actionText(utf16(`\uFEFF${declared16}`, true))).toBe("Café crème — “ok”");
    expect(actionText(utf16(`\uFEFF${declared16}`, false))).toBe("Café crème — “ok”");
    expect(actionText(utf16(declared16, true))).toBe("Café crème — “ok”");
    expect(actionText(encoder.encode(declared16))).toBe("Café crème — “ok”");
    expect(actionText(encoder.encode(script("")).buffer as ArrayBuffer)).toBe("Café crème — “ok”");
  });

  it("rejects bytes it cannot decode instead of importing replacement characters", () => {
    const latin1 = singleByte(script("").replace(/ — “ok”/, ""));
    expect(() => decodeFdx(latin1)).toThrow("not valid UTF-8 text");
    const declaredUtf8 = singleByte(
      script(`<?xml version="1.0" encoding="utf-8"?>`).replace(/ — “ok”/, ""),
    );
    expect(() => decodeFdx(declaredUtf8)).toThrow("not valid utf-8 text");
    expect(() =>
      decodeFdx(new TextEncoder().encode(script(`<?xml version="1.0" encoding="x-made-up"?>`))),
    ).toThrow("unsupported text encoding (x-made-up)");
  });
});

const styledScript = (runs: string) =>
  `<FinalDraft DocumentType="Script" Version="5"><Content><Paragraph Type="Action">${runs}</Paragraph></Content></FinalDraft>`;

const withoutId = ({ id: _id, ...paragraph }: ScreenplayParagraph) => paragraph;

describe("FDX styled text runs", () => {
  it.each<[string, TextStyle]>([
    ["Bold", "bold"],
    ["Italic", "italic"],
    ["Underline", "underline"],
    ["Strikeout", "strikeout"],
    ["AllCaps", "allcaps"],
  ])("imports and exports a %s run", (value, style) => {
    const [paragraph] = parseFdx(
      styledScript(`<Text>She is </Text><Text Style="${value}">not</Text><Text> alone.</Text>`),
    );
    expect(withoutId(paragraph)).toEqual({
      type: "action",
      text: "She is not alone.",
      styles: [{ start: 7, end: 10, styles: [style] }],
    });
    const xml = serializeFdx([paragraph]);
    expect(xml).toContain(
      `<Text>She is </Text><Text Style="${value}">not</Text><Text> alone.</Text>`,
    );
    expect(withoutId(parseFdx(xml)[0])).toEqual(withoutId(paragraph));
  });

  it("imports and exports combined styles, written in Final Draft's order", () => {
    const [paragraph] = parseFdx(
      styledScript(
        `<Text>She is </Text><Text Style="Italic">not</Text><Text> </Text><Text Style="Underline+Bold">alone</Text><Text>.</Text>`,
      ),
    );
    expect(paragraph.styles).toEqual([
      { start: 7, end: 10, styles: ["italic"] },
      { start: 11, end: 16, styles: ["bold", "underline"] },
    ]);
    const xml = serializeFdx([paragraph]);
    expect(xml).toContain(
      `<Text>She is </Text><Text Style="Italic">not</Text><Text> </Text><Text Style="Bold+Underline">alone</Text><Text>.</Text>`,
    );
    const again = parseFdx(xml)[0];
    expect(withoutId(again)).toEqual(withoutId(paragraph));
    expect(serializeFdx([{ ...again, id: paragraph.id }])).toBe(xml);
  });

  it("round-trips every style at once and styled text at the paragraph's edges", () => {
    const [paragraph] = parseFdx(
      styledScript(
        `<Text Style="Bold+Italic+Underline+Strikeout+AllCaps">all</Text><Text> mid </Text><Text Style="Bold">end</Text>`,
      ),
    );
    expect(paragraph.styles).toEqual([
      { start: 0, end: 3, styles: ["bold", "italic", "underline", "strikeout", "allcaps"] },
      { start: 8, end: 11, styles: ["bold"] },
    ]);
    expect(withoutId(parseFdx(serializeFdx([paragraph]))[0])).toEqual(withoutId(paragraph));
  });

  it("merges neighbouring runs with the same styles and skips empty or plain styled runs", () => {
    const [paragraph] = parseFdx(
      styledScript(
        `<Text Style="Bold">ca</Text><Text Style="bold">reful</Text><Text Style="Bold"></Text><Text Style="">,</Text><Text Style="Font"> now</Text>`,
      ),
    );
    expect(paragraph.text).toBe("careful, now");
    expect(paragraph.styles).toEqual([{ start: 0, end: 7, styles: ["bold"] }]);
    expect(serializeFdx([paragraph])).toContain(
      `"><Text Style="Bold">careful</Text><Text>, now</Text></Paragraph>`,
    );
  });

  it("leaves unstyled paragraphs without styles and exports them as one plain run", () => {
    const [paragraph] = parseFdx(styledScript(`<Text>One </Text><Text>cut.</Text>`));
    expect(paragraph).not.toHaveProperty("styles");
    expect(serializeFdx([paragraph])).toContain(`"><Text>One cut.</Text></Paragraph>`);
  });

  it("escapes styled text and drops control characters inside styled runs", () => {
    const xml = serializeFdx([
      {
        id: "p1",
        type: "action",
        text: "a <b> & \u0001c",
        styles: [{ start: 2, end: 10, styles: ["italic"] }],
      },
    ]);
    expect(xml).toContain(`<Text>a </Text><Text Style="Italic">&lt;b&gt; &amp; c</Text>`);
    expect(parseFdx(xml)[0].text).toBe("a <b> & c");
  });

  it("parses Style attributes case-insensitively and ignores unknown names", () => {
    expect(parseStyleAttribute("underline + BOLD+Hidden")).toEqual(["bold", "underline"]);
    expect(parseStyleAttribute(null)).toEqual([]);
  });

  it("normalizes runs: clipped, sorted, merged, with later runs winning where they overlap", () => {
    expect(
      normalizeStyledRuns(
        [
          { start: 6, end: 20, styles: ["italic"] },
          { start: -2, end: 3, styles: ["bold"] },
          { start: 3, end: 5, styles: ["bold"] },
          { start: 4, end: 7, styles: [] },
        ],
        10,
      ),
    ).toEqual([
      { start: 0, end: 4, styles: ["bold"] },
      { start: 7, end: 10, styles: ["italic"] },
    ]);
    expect(normalizeStyledRuns([{ start: 0, end: 3, styles: [] }], 3)).toBeUndefined();
    expect(normalizeStyledRuns(undefined, 3)).toBeUndefined();
  });
});
