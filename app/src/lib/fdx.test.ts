import { describe, expect, it } from "vitest";
import {
  blankParagraph,
  cycleParagraphType,
  decodeFdx,
  nextParagraphType,
  parseFdx,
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

describe("FDX locked pages", () => {
  // Positions count every paragraph's text plus one separator: "INT. ROOM - DAY" is 15
  // characters, so the blank action starts at 16, "ADA" at 17, and the speech at 21.
  const locked = `<?xml version="1.0" encoding="UTF-8"?>
<FinalDraft DocumentType="Script" Version="5">
  <Content>
    <Paragraph Type="Scene Heading"><Text>INT. ROOM - DAY</Text></Paragraph>
    <Paragraph Type="Action"><Text></Text></Paragraph>
    <Paragraph Type="Character"><Text>ADA</Text></Paragraph>
    <Paragraph Type="Dialogue"><Text>The first half. The second half.</Text></Paragraph>
    <Paragraph Type="Action"><Text>She leaves.</Text></Paragraph>
  </Content>
  <LockedPages>
    <LockedPage LevelIndex="0" LockLevel="0" PageNumber="12" Position="0"/>
    <LockedPage LevelIndex="1" LockLevel="1" PageNumber="12A" Position="16"/>
    <LockedPage LevelIndex="2" LockLevel="0" PageNumber="13" Position="37"/>
    <LockedPage LevelIndex="3" LockLevel="0" PageNumber="14" Position="999"/>
  </LockedPages>
</FinalDraft>`;

  it("imports each locked page onto the paragraph it starts in", () => {
    expect(parseFdx(locked).map(({ text, lockedPage }) => ({ text, lockedPage }))).toEqual([
      { text: "INT. ROOM - DAY", lockedPage: { page: "12", offset: 0 } },
      // The blank action is dropped, so its lock moves to the next paragraph.
      { text: "ADA", lockedPage: { page: "12A", offset: 0, level: 1 } },
      { text: "The first half. The second half.", lockedPage: { page: "13", offset: 16 } },
      { text: "She leaves.", lockedPage: undefined },
    ]);
  });

  it("drops locks past the end of the script and ignores malformed entries", () => {
    const malformed = locked.replace(
      "</LockedPages>",
      `<LockedPage PageNumber="" Position="5"/><LockedPage PageNumber="2" Position="x"/></LockedPages>`,
    );
    expect(parseFdx(malformed).flatMap(({ lockedPage }) => lockedPage?.page ?? [])).toEqual([
      "12",
      "12A",
      "13",
    ]);
  });

  it("round-trips locked page numbers and positions", () => {
    const exported = serializeFdx(parseFdx(locked));
    expect(exported).toContain(
      `<LockedPage LevelIndex="1" LockLevel="1" PageNumber="12A" Position="16"/>`,
    );
    expect(exported).toContain(
      `<LockedPage LevelIndex="2" LockLevel="0" PageNumber="13" Position="36"/>`,
    );
    const reimported = parseFdx(exported);
    expect(reimported.map(({ lockedPage }) => lockedPage)).toEqual(
      parseFdx(locked).map(({ lockedPage }) => lockedPage),
    );
  });

  it("moves each exported lock with its paragraph after edits", () => {
    const [heading, ...rest] = parseFdx(locked);
    const edited = [{ ...heading, text: "INT. HALL - DAY" }, ...rest];
    edited[2] = { ...edited[2], text: "Cut." };
    const exported = serializeFdx(edited);
    // The speech shrank below its lock's offset, so the lock clamps to the speech's end.
    expect(exported).toContain(`PageNumber="13" Position="24"/>`);
    expect(
      new DOMParser().parseFromString(exported, "application/xml").querySelector("parsererror"),
    ).toBeNull();
  });

  it("exports no locked pages list for an unlocked script", () => {
    expect(serializeFdx(parseFdx(document))).not.toContain("LockedPages");
  });
});
