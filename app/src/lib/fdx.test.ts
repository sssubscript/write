import { describe, expect, it } from "vitest";
import {
  blankParagraph,
  cycleParagraphType,
  decodeFdx,
  nextParagraphType,
  parseFdx,
  parseFdxScript,
  serializeFdx,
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

describe("FDX script notes (#457)", () => {
  const notesOf = (xml: string) => {
    const { paragraphs, notes } = parseFdxScript(xml);
    const index = new Map(paragraphs.map((paragraph, at) => [paragraph.id, at]));
    return notes.map(({ paragraphId, ...note }) => ({
      paragraph: index.get(paragraphId),
      ...note,
    }));
  };
  const wrap = (content: string) =>
    `<FinalDraft DocumentType="Script" Version="5"><Content>${content}</Content></FinalDraft>`;

  it("imports a script note as a note on the text it sits before", () => {
    const xml = wrap(`<Paragraph Type="Action">
  <ScriptNote><Paragraph><Text>Cut this line?</Text></Paragraph></ScriptNote>
  <Text>She waits.</Text>
</Paragraph>`);

    expect(parseFdx(xml).map(({ text }) => text)).toEqual(["She waits."]);
    expect(notesOf(xml)).toEqual([
      { paragraph: 0, start: 0, end: 10, quote: "She waits.", body: "Cut this line?" },
    ]);
  });

  it("marks the run after a note, or the run before one at the end of the paragraph", () => {
    const xml =
      wrap(`<Paragraph Type="Action"><Text>One </Text><ScriptNote><Paragraph><Text>Bolder?</Text></Paragraph><Paragraph><Text>Or cut.</Text></Paragraph></ScriptNote><Text Style="Bold">careful</Text><Text> cut.</Text><ScriptNote><Paragraph><Text>End note</Text></Paragraph></ScriptNote></Paragraph>
<Paragraph Type="Action">Bare text<ScriptNote><Paragraph><Text>Bare note</Text></Paragraph></ScriptNote> continues.</Paragraph>`);

    expect(notesOf(xml)).toEqual([
      { paragraph: 0, start: 4, end: 11, quote: "careful", body: "Bolder?\nOr cut." },
      { paragraph: 0, start: 11, end: 16, quote: " cut.", body: "End note" },
      { paragraph: 1, start: 9, end: 20, quote: " continues.", body: "Bare note" },
    ]);
  });

  it("moves notes on paragraphs without text to the next paragraph with text", () => {
    const xml = wrap(`<Paragraph Type="Scene Heading"><Text>INT. ROOM</Text></Paragraph>
<Paragraph Type="Action"><ScriptNote><Paragraph><Text>Orphan</Text></Paragraph></ScriptNote></Paragraph>
<Paragraph Type="Character"><ScriptNote><Paragraph><Text>Empty name</Text></Paragraph></ScriptNote></Paragraph>
<Paragraph Type="Dialogue"><Text>Hi.</Text></Paragraph>
<Paragraph Type="Action"><ScriptNote><Paragraph><Text>Trailing</Text></Paragraph></ScriptNote></Paragraph>
<Paragraph Type="Action"><ScriptNote><Paragraph><Text>   </Text></Paragraph></ScriptNote><Text>Late.</Text></Paragraph>`);

    expect(parseFdx(xml).map(({ text }) => text)).toEqual(["INT. ROOM", "", "Hi.", "Late."]);
    expect(notesOf(xml)).toEqual([
      { paragraph: 2, start: 0, end: 3, quote: "Hi.", body: "Orphan" },
      { paragraph: 2, start: 0, end: 3, quote: "Hi.", body: "Empty name" },
      { paragraph: 3, start: 0, end: 5, quote: "Late.", body: "Trailing" },
    ]);
  });

  it("keeps notes of a script without text paragraphs out of the result", () => {
    expect(
      parseFdxScript(
        wrap(
          `<Paragraph Type="Action"><ScriptNote><Paragraph><Text>Alone</Text></Paragraph></ScriptNote></Paragraph>`,
        ),
      ),
    ).toEqual({ paragraphs: [], notes: [] });
  });

  it("exports notes as script notes before the text they mark and imports them back", () => {
    const paragraphs = [
      { id: "scene", type: "scene-heading" as const, text: "INT. ROOM" },
      { id: "action", type: "action" as const, text: "She waits by the door." },
      { id: "empty", type: "character" as const, text: "" },
    ];
    const xml = serializeFdx(paragraphs, [
      { paragraphId: "action", start: 4, end: 9, body: "Cut <this> & that?" },
      { paragraphId: "action", start: 13, end: 22, body: "Two\nlines" },
      { paragraphId: "scene", start: 0, end: 9, body: "   " },
      { paragraphId: "empty", start: 0, end: 0, body: "No text" },
      { paragraphId: "missing", start: 0, end: 1, body: "Gone" },
    ]);

    expect(xml).toContain(
      "<Text>She </Text><ScriptNote><Paragraph><Text>Cut &lt;this&gt; &amp; that?</Text></Paragraph></ScriptNote><Text>waits</Text><Text> by </Text><ScriptNote><Paragraph><Text>Two</Text></Paragraph><Paragraph><Text>lines</Text></Paragraph></ScriptNote><Text>the door.</Text>",
    );
    expect(xml).toContain('<Paragraph Type="Scene Heading" UUID="scene"><Text>INT. ROOM</Text>');
    expect(xml).toContain(
      '<Paragraph Type="Character" UUID="empty"><ScriptNote><Paragraph><Text>No text</Text></Paragraph></ScriptNote></Paragraph>',
    );
    expect(xml).not.toContain("Gone");
    expect(parseFdx(xml).map(({ text }) => text)).toEqual([
      "INT. ROOM",
      "She waits by the door.",
      "",
    ]);
    expect(notesOf(xml)).toEqual([
      { paragraph: 1, start: 4, end: 9, quote: "waits", body: "Cut <this> & that?" },
      { paragraph: 1, start: 13, end: 22, quote: "the door.", body: "Two\nlines" },
      // The note on the empty character name moves to the last paragraph with text.
      { paragraph: 1, start: 0, end: 22, quote: "She waits by the door.", body: "No text" },
    ]);
  });

  it("writes a note with an empty or out-of-range mark after the paragraph text", () => {
    const xml = serializeFdx(
      [{ id: "action", type: "action", text: "Short." }],
      [
        { paragraphId: "action", start: 4, end: 40, body: "Clamped" },
        { paragraphId: "action", start: 3, end: 3, body: "Point" },
      ],
    );

    expect(xml).toContain(
      "<Text>Shor</Text><ScriptNote><Paragraph><Text>Clamped</Text></Paragraph></ScriptNote><Text>t.</Text><ScriptNote><Paragraph><Text>Point</Text></Paragraph></ScriptNote></Paragraph>",
    );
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
