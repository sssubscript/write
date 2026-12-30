import { describe, expect, it } from "vitest";
import {
  blankParagraph,
  cycleParagraphType,
  decodeFdx,
  exportedFdxType,
  nextParagraphType,
  normalizeStyledRuns,
  paragraphTypeLabel,
  paragraphTypes,
  parseFdx,
  parseFdxDocument,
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

  it("marks the second speech of a dual dialogue block", () => {
    expect(parseFdx(document).map(({ text, dual }) => ({ text, dual }))).toEqual([
      { text: "INT. ROOM - NIGHT", dual: undefined },
      { text: "One careful cut.", dual: undefined },
      { text: "ADA", dual: undefined },
      { text: "Left side.", dual: undefined },
      { text: "LIN", dual: true },
      { text: "Right side.", dual: undefined },
    ]);
  });

  it("round-trips dual dialogue as one wrapped block, from either form", () => {
    const unwrapped = parseFdx(document);
    const xml = serializeFdx(unwrapped);

    expect(xml).toContain("<Paragraph>\n      <DualDialogue>");
    expect(xml.match(/<DualDialogue>/g)).toHaveLength(1);
    const block = /<DualDialogue>([\s\S]*)<\/DualDialogue>/.exec(xml)?.[1] || "";
    expect([...block.matchAll(/<Text>([^<]*)<\/Text>/g)].map((match) => match[1])).toEqual([
      "ADA",
      "Left side.",
      "LIN",
      "Right side.",
    ]);
    const strip = (paragraphs: ReturnType<typeof parseFdx>) =>
      paragraphs.map(({ type, text, dual }) => ({ type, text, dual }));
    expect(strip(parseFdx(xml))).toEqual(strip(unwrapped));
  });

  it("exports a dual flag with no speech before it as an ordinary paragraph", () => {
    const xml = serializeFdx([
      { id: "a", type: "action", text: "Alone." },
      { id: "b", type: "character", text: "LIN", dual: true },
    ]);

    expect(xml).not.toContain("DualDialogue");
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
    expect(parseFdx(wrapped).find(({ text }) => text === "ALICE")?.dual).toBe(true);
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

  it("imports scene titles and summaries from scene properties", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<FinalDraft DocumentType="Script" Version="5"><Content>
<Paragraph Type="Scene Heading"><SceneProperties Color="#FFFF00" Title=" Arrival "><SceneArcBeats><CharacterArcBeat Name="MAYA"><Paragraph><Text>Arc beat</Text></Paragraph></CharacterArcBeat></SceneArcBeats><Summary><Paragraph><Text>Maya reaches </Text><Text Style="Bold">the station</Text><Text>.</Text></Paragraph><Paragraph><Text>Nobody waits.</Text></Paragraph></Summary></SceneProperties><Text>INT. STATION - NIGHT</Text></Paragraph>
<Paragraph Type="Scene Heading"><SceneProperties Title=""><Summary><Paragraph><Text>  </Text></Paragraph></Summary></SceneProperties><Text>EXT. PLATFORM - NIGHT</Text></Paragraph>
<Paragraph Type="Action"><SceneProperties Title="Not a scene"/><Text>A train.</Text></Paragraph>
</Content></FinalDraft>`;

    const [arrival, platform, action] = parseFdx(xml);
    expect(arrival).toMatchObject({
      type: "scene-heading",
      text: "INT. STATION - NIGHT",
      sceneTitle: "Arrival",
      sceneSummary: "Maya reaches the station.\nNobody waits.",
    });
    expect(platform).not.toHaveProperty("sceneTitle");
    expect(platform).not.toHaveProperty("sceneSummary");
    expect(action).not.toHaveProperty("sceneTitle");
  });

  it("exports scene titles and summaries as scene properties that import again", () => {
    const paragraphs = [
      {
        id: "s1",
        type: "scene-heading" as const,
        text: "INT. STATION - NIGHT",
        sceneTitle: 'Arrival & "departure"',
        sceneSummary: "Maya reaches <the> station.\nNobody waits.",
      },
      { id: "s2", type: "scene-heading" as const, text: "EXT. PLATFORM", sceneTitle: "Platform" },
      { id: "s3", type: "scene-heading" as const, text: "INT. CAB", sceneSummary: "A ride." },
      { id: "s4", type: "scene-heading" as const, text: "INT. HOME" },
      { id: "a1", type: "action" as const, text: "Home.", sceneTitle: "Ignored" },
    ];

    const xml = serializeFdx(paragraphs);
    expect(xml).toContain(
      '<SceneProperties Title="Arrival &amp; &quot;departure&quot;"><Summary><Paragraph><Text>Maya reaches &lt;the&gt; station.</Text></Paragraph><Paragraph><Text>Nobody waits.</Text></Paragraph></Summary></SceneProperties><Text>INT. STATION - NIGHT</Text>',
    );
    expect(xml).toContain('<SceneProperties Title="Platform"></SceneProperties>');
    expect(xml).toContain("<SceneProperties><Summary>");
    expect(xml.match(/<SceneProperties/g)).toHaveLength(3);
    expect(parseFdx(xml).map(({ id: _, ...rest }) => rest)).toEqual([
      {
        type: "scene-heading",
        text: "INT. STATION - NIGHT",
        sceneTitle: 'Arrival & "departure"',
        sceneSummary: "Maya reaches <the> station.\nNobody waits.",
      },
      { type: "scene-heading", text: "EXT. PLATFORM", sceneTitle: "Platform" },
      { type: "scene-heading", text: "INT. CAB", sceneSummary: "A ride." },
      { type: "scene-heading", text: "INT. HOME" },
      { type: "action", text: "Home." },
    ]);
  });

  it("exports a Final Draft document that round-trips text and element types", () => {
    const paragraphs = parseFdx(document);
    const withoutIds = (items: typeof paragraphs) =>
      items.map(({ type, text }) => ({ type, text }));
    expect(withoutIds(parseFdx(serializeFdx(paragraphs)))).toEqual(withoutIds(paragraphs));
  });

  it("imports and exports New Act, End of Act, and Lyrics under their Final Draft names", () => {
    const xml = `<FinalDraft DocumentType="Script" Version="5"><Content>
<Paragraph Type="New Act"><Text>ACT ONE</Text></Paragraph>
<Paragraph Type="Character"><Text>MARA</Text></Paragraph>
<Paragraph Type="Lyrics"><Text>Happy birthday to you</Text></Paragraph>
<Paragraph Type="end  of act"><Text>END OF ACT ONE</Text></Paragraph>
</Content></FinalDraft>`;
    const paragraphs = parseFdx(xml);

    expect(paragraphs.map(({ type, text }) => ({ type, text }))).toEqual([
      { type: "new-act", text: "ACT ONE" },
      { type: "character", text: "MARA" },
      { type: "lyrics", text: "Happy birthday to you" },
      { type: "end-of-act", text: "END OF ACT ONE" },
    ]);
    const exported = serializeFdx(paragraphs);
    expect(exported).toContain('<Paragraph Type="New Act"');
    expect(exported).toContain('<Paragraph Type="Lyrics"');
    expect(exported).toContain('<Paragraph Type="End of Act"');
    expect(parseFdx(exported).map(({ type }) => type)).toEqual(paragraphs.map(({ type }) => type));
  });

  it("keeps an unknown element type's name through import and export", () => {
    const xml = `<FinalDraft DocumentType="Script" Version="5"><Content>
<Paragraph Type="Cast List"><Text>MARA, a singer</Text></Paragraph>
<Paragraph Type=" Outline 1 "><Text>Act structure</Text></Paragraph>
<Paragraph Type="Q&amp;A &lt;Center&gt;"><Text>Centered.</Text></Paragraph>
<Paragraph><Text>No type at all.</Text></Paragraph>
</Content></FinalDraft>`;
    const paragraphs = parseFdx(xml);

    expect(paragraphs.map(({ type, fdxType, text }) => ({ type, fdxType, text }))).toEqual([
      { type: "action", fdxType: "Cast List", text: "MARA, a singer" },
      { type: "action", fdxType: "Outline 1", text: "Act structure" },
      { type: "action", fdxType: "Q&A <Center>", text: "Centered." },
      { type: "action", fdxType: undefined, text: "No type at all." },
    ]);
    const exported = serializeFdx(paragraphs);
    expect(exported).toContain('<Paragraph Type="Cast List"');
    expect(exported).toContain('<Paragraph Type="Q&amp;A &lt;Center&gt;"');
    expect(parseFdx(exported).map(({ fdxType }) => fdxType)).toEqual(
      paragraphs.map(({ fdxType }) => fdxType),
    );
  });

  it("exports an imported type name only while the paragraph is still Action", () => {
    expect(exportedFdxType({ type: "action", fdxType: "Teaser" })).toBe("Teaser");
    expect(exportedFdxType({ type: "dialogue", fdxType: "Teaser" })).toBe("Dialogue");
    expect(exportedFdxType({ type: "action" })).toBe("Action");
    expect(paragraphTypeLabel({ type: "action", fdxType: "Teaser" })).toBe("Teaser");
    expect(paragraphTypeLabel({ type: "lyrics", fdxType: "Teaser" })).toBe("Lyrics");
    expect(paragraphTypeLabel({ type: "new-act" })).toBe("New act");
  });

  it("imports forced page breaks and paragraph alignment (#460)", () => {
    const paragraphs = parseFdx(`<FinalDraft DocumentType="Script" Version="3"><Content>
      <Paragraph Type="Action"><Text>Segment 1 ends.</Text></Paragraph>
      <Paragraph StartsNewPage="Yes" Type="General"><Text>Segment 2 - Beta Decay</Text></Paragraph>
      <Paragraph Alignment="Center" Type="Action"><Text>THE END</Text></Paragraph>
      <Paragraph Alignment=" right " StartsNewPage="No" Type="Action"><Text>Right.</Text></Paragraph>
      <Paragraph Alignment="Diagonal" Type="Action"><Text>Unknown.</Text></Paragraph>
    </Content></FinalDraft>`);

    expect(paragraphs.map(({ id: _id, ...paragraph }) => paragraph)).toEqual([
      { type: "action", text: "Segment 1 ends." },
      { type: "general", text: "Segment 2 - Beta Decay", startsNewPage: true },
      { type: "action", text: "THE END", alignment: "center" },
      { type: "action", text: "Right.", alignment: "right" },
      { type: "action", text: "Unknown." },
    ]);
  });

  it("round-trips forced page breaks and paragraph alignment through export (#460)", () => {
    const paragraphs: ScreenplayParagraph[] = [
      { id: "a", type: "general", text: "Segment 2", startsNewPage: true },
      { id: "b", type: "action", text: "THE END", alignment: "center" },
      { id: "c", type: "transition", text: "CUT TO:", alignment: "left", startsNewPage: true },
      { id: "d", type: "action", text: "Justified.", alignment: "full" },
      { id: "e", type: "action", text: "Plain." },
    ];
    const xml = serializeFdx(paragraphs);

    expect(xml).toContain('<Paragraph StartsNewPage="Yes" Type="General" UUID="a">');
    expect(xml).toContain('<Paragraph Alignment="Center" Type="Action" UUID="b">');
    expect(xml).toContain('<Paragraph Type="Action" UUID="e">');
    expect(parseFdx(xml).map(({ id: _id, ...paragraph }) => paragraph)).toEqual(
      paragraphs.map(({ id: _id, ...paragraph }) => paragraph),
    );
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
    expect(nextParagraphType("new-act")).toBe("scene-heading");
    expect(nextParagraphType("end-of-act")).toBe("new-act");
    expect(nextParagraphType("lyrics")).toBe("action");
    // Act breaks and lyrics are outside the Tab cycle, which steps from them to its ends.
    expect(cycleParagraphType("general")).toBe("scene-heading");
    expect(cycleParagraphType("lyrics")).toBe("scene-heading");
    expect(cycleParagraphType("new-act", -1)).toBe("general");
  });

  it("creates an empty screenplay element without an imported document", () => {
    expect(blankParagraph()).toMatchObject({ type: "scene-heading", text: "" });
  });
});

describe("FDX script notes (#457)", () => {
  const notesOf = (xml: string) => {
    const { paragraphs, notes } = parseFdxDocument(xml);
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
    const { paragraphs, notes } = parseFdxDocument(
      wrap(
        `<Paragraph Type="Action"><ScriptNote><Paragraph><Text>Alone</Text></Paragraph></ScriptNote></Paragraph>`,
      ),
    );
    expect({ paragraphs, notes }).toEqual({ paragraphs: [], notes: [] });
  });

  it("exports notes as script notes before the text they mark and imports them back", () => {
    const paragraphs = [
      { id: "scene", type: "scene-heading" as const, text: "INT. ROOM" },
      { id: "action", type: "action" as const, text: "She waits by the door." },
      { id: "empty", type: "character" as const, text: "" },
    ];
    const xml = serializeFdx(paragraphs, undefined, [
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
    const xml = serializeFdx([{ id: "action", type: "action", text: "Short." }], undefined, [
      { paragraphId: "action", start: 4, end: 40, body: "Clamped" },
      { paragraphId: "action", start: 3, end: 3, body: "Point" },
    ]);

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

const revisedDocument = `<?xml version="1.0" encoding="UTF-8"?>
<FinalDraft DocumentType="Script" Version="5">
  <Content>
    <Paragraph Type="Character"><Text>ADA</Text></Paragraph>
    <Paragraph Type="Dialogue"><Text>I </Text><Text RevisionID="2">changed</Text><Text RevisionID="2" Style="Bold"> my</Text><Text> mind.</Text><DeletedText RevisionID="2">never</DeletedText></Paragraph>
    <Paragraph Type="Action"><Text RevisionID="1">Pink </Text><Text RevisionID="2">blue.</Text></Paragraph>
  </Content>
  <Revisions ActiveSet="2" RevisionMode="Off">
    <Revision Color="Pink" ID="1" Mark="*" Name="Pink Rev." Style=""/>
    <Revision Color="Blue" ID="2" Mark="#" Name="Blue Rev." Style="Bold"/>
  </Revisions>
</FinalDraft>`;

describe("FDX revision sets", () => {
  it("imports revision sets and which text runs belong to each", () => {
    const { paragraphs, revisions } = parseFdxDocument(revisedDocument);

    expect(revisions).toEqual({
      activeSet: "2",
      sets: [
        { id: "1", name: "Pink Rev.", mark: "*", color: "Pink", style: "" },
        { id: "2", name: "Blue Rev.", mark: "#", color: "Blue", style: "Bold" },
      ],
    });
    expect(paragraphs.map(({ text, revisions }) => ({ text, revisions }))).toEqual([
      { text: "ADA", revisions: undefined },
      { text: "I changed my mind.", revisions: [{ start: 2, end: 12, revision: "2" }] },
      {
        text: "Pink blue.",
        revisions: [
          { start: 0, end: 5, revision: "1" },
          { start: 5, end: 10, revision: "2" },
        ],
      },
    ]);
  });

  it("leaves documents without revisions unchanged", () => {
    const { paragraphs, revisions } = parseFdxDocument(document);
    expect(revisions).toBeNull();
    expect(paragraphs.every((paragraph) => !("revisions" in paragraph))).toBe(true);
    expect(serializeFdx(paragraphs)).not.toContain("Revision");
  });

  it("round-trips revision sets and per-run revision ids through export", () => {
    const imported = parseFdxDocument(revisedDocument);
    const xml = serializeFdx(imported.paragraphs, undefined, [], imported.revisions);

    expect(xml).toContain(
      '<Text>I </Text><Text RevisionID="2">changed</Text><Text Style="Bold" RevisionID="2"> my</Text><Text> mind.</Text>',
    );
    expect(xml).toContain('<Revisions ActiveSet="2">');
    const reimported = parseFdxDocument(xml);
    expect(reimported.revisions).toEqual(imported.revisions);
    expect(
      reimported.paragraphs.map(({ type, text, revisions }) => ({ type, text, revisions })),
    ).toEqual(imported.paragraphs.map(({ type, text, revisions }) => ({ type, text, revisions })));
  });

  it("splits revised runs and script notes into runs of their own on export", () => {
    const paragraph = {
      id: "p",
      type: "dialogue" as const,
      text: "I changed my mind.",
      revisions: [{ start: 2, end: 18, revision: "2" }],
    };
    const xml = serializeFdx([paragraph], undefined, [
      { paragraphId: "p", start: 10, end: 12, body: "Too blunt?" },
    ]);
    expect(xml).toContain(
      '<Text>I </Text><Text RevisionID="2">changed </Text><ScriptNote><Paragraph><Text>Too blunt?</Text></Paragraph></ScriptNote><Text RevisionID="2">my</Text><Text RevisionID="2"> mind.</Text>',
    );
    const reimported = parseFdxDocument(xml);
    expect(reimported.paragraphs[0].revisions).toEqual(paragraph.revisions);
    expect(reimported.notes.map(({ start, end, body }) => ({ start, end, body }))).toEqual([
      { start: 10, end: 12, body: "Too blunt?" },
    ]);
  });

  it("exports only the part of a revised run that is still in the text", () => {
    const xml = serializeFdx([
      {
        id: "p",
        type: "action",
        text: "Short & sweet",
        revisions: [
          { start: 0, end: 5, revision: "3" },
          { start: 3, end: 40, revision: "4" },
        ],
      },
    ]);
    expect(xml).toContain(
      '<Text RevisionID="3">Short</Text><Text RevisionID="4"> &amp; sweet</Text></Paragraph>',
    );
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

describe("FDX scene numbers", () => {
  const numbered = `<?xml version="1.0" encoding="UTF-8"?>
<FinalDraft DocumentType="Script" Version="5">
  <Content>
    <Paragraph Number="12" Type="Scene Heading"><Text>INT. DEPOT - DAY</Text></Paragraph>
    <Paragraph Type="Action"><Text>Trains idle.</Text></Paragraph>
    <Paragraph Number="12A" Type="Scene Heading"><Text>INT. STATION - NIGHT</Text></Paragraph>
    <Paragraph Number=" 13 " Type="Scene Heading"><Text>EXT. PLATFORM - NIGHT</Text></Paragraph>
    <Paragraph Number="" Type="Scene Heading"><Text>EXT. TRACKS - NIGHT</Text></Paragraph>
    <Paragraph Number="99" Type="Action"><Text>Not a scene.</Text></Paragraph>
  </Content>
</FinalDraft>`;

  it("imports each scene heading's number as written, including letter suffixes", () => {
    expect(parseFdx(numbered).map(({ type, sceneNumber }) => ({ type, sceneNumber }))).toEqual([
      { type: "scene-heading", sceneNumber: "12" },
      { type: "action", sceneNumber: undefined },
      { type: "scene-heading", sceneNumber: "12A" },
      { type: "scene-heading", sceneNumber: "13" },
      { type: "scene-heading", sceneNumber: undefined },
      { type: "action", sceneNumber: undefined },
    ]);
    expect(parseFdx(numbered)[4]).not.toHaveProperty("sceneNumber");
  });

  it("writes Number back on numbered scene headings only", () => {
    const xml = serializeFdx([
      { id: "a", type: "scene-heading", text: "INT. STATION - NIGHT", sceneNumber: "12A" },
      { id: "b", type: "scene-heading", text: "INT. NEW - DAY" },
      { id: "c", type: "action", text: "Stale.", sceneNumber: "7" },
      { id: "d", type: "scene-heading", text: "EXT. ODD", sceneNumber: `4"<B>` },
    ]);
    expect(xml).toContain(
      `<Paragraph Number="12A" Type="Scene Heading" UUID="a"><Text>INT. STATION - NIGHT</Text></Paragraph>`,
    );
    expect(xml).toContain(`<Paragraph Type="Scene Heading" UUID="b">`);
    expect(xml).toContain(`<Paragraph Type="Action" UUID="c">`);
    expect(xml).toContain(`Number="4&quot;&lt;B&gt;"`);
  });

  it("keeps every scene number through an import, export, and re-import", () => {
    const imported = parseFdx(numbered);
    const reimported = parseFdx(serializeFdx(imported));
    expect(reimported.map(({ type, text, sceneNumber }) => ({ type, text, sceneNumber }))).toEqual(
      imported.map(({ type, text, sceneNumber }) => ({ type, text, sceneNumber })),
    );
    expect(reimported.flatMap(({ sceneNumber }) => sceneNumber ?? [])).toEqual(["12", "12A", "13"]);
  });
});

// Constructs found in the #450 corpus of public Final Draft files, reduced to synthetic fixtures.
describe("FDX format coverage", () => {
  const plain = (paragraphs: ReturnType<typeof parseFdx>) =>
    paragraphs.map(({ type, text }) => ({ type, text }));
  const fdx = (content: string, sections = "") =>
    `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>\n<FinalDraft DocumentType="Script" Template="No" Version="5"><Content>${content}</Content>${sections}</FinalDraft>`;

  it("exports every element type under its Final Draft name and imports it back", () => {
    const paragraphs = paragraphTypes.map(({ value }, index) => ({
      id: `p${index}`,
      type: value,
      text: `Text ${index}`,
    }));
    const xml = serializeFdx(paragraphs);
    const exported = new DOMParser().parseFromString(xml, "application/xml");

    expect(
      Array.from(exported.querySelectorAll("Content > Paragraph"), (p) => p.getAttribute("Type")),
    ).toEqual([
      "Scene Heading",
      "Action",
      "Character",
      "Dialogue",
      "Parenthetical",
      "Transition",
      "Shot",
      "General",
      "New Act",
      "End of Act",
      "Lyrics",
    ]);
    expect(plain(parseFdx(xml))).toEqual(paragraphs.map(({ type, text }) => ({ type, text })));
  });

  it("reads element type names regardless of case and surrounding spaces", () => {
    expect(
      plain(
        parseFdx(
          fdx(`<Paragraph Type=" scene HEADING "><Text>INT. HALL - DAY</Text></Paragraph>
<Paragraph Type="SlugLine"><Text>EXT. YARD - NIGHT</Text></Paragraph>
<Paragraph Type="CHARACTER"><Text>MAYA</Text></Paragraph>
<Paragraph Type="dialogue"><Text>Hi.</Text></Paragraph>`),
        ),
      ),
    ).toEqual([
      { type: "scene-heading", text: "INT. HALL - DAY" },
      { type: "scene-heading", text: "EXT. YARD - NIGHT" },
      { type: "character", text: "MAYA" },
      { type: "dialogue", text: "Hi." },
    ]);
  });

  it("imports other Final Draft element types as Action that keeps the type's name", () => {
    const types = ["Cast List", "Outline 1", "Outline Body", "Teaser", "Center"];
    const xml = fdx(
      [...types.map((type) => `<Paragraph Type="${type}"><Text>${type} text</Text></Paragraph>`)]
        .concat(`<Paragraph><Text>No type</Text></Paragraph>`)
        .join("\n"),
    );

    expect(parseFdx(xml).map(({ type, fdxType, text }) => ({ type, fdxType, text }))).toEqual([
      ...types.map((type) => ({ type: "action", fdxType: type, text: `${type} text` })),
      { type: "action", fdxType: undefined, text: "No type" },
    ]);
  });

  it("imports only the script body, not the title page, headers, or other sections", () => {
    const sections = `<ElementSettings Type="Action"><FontSpec Font="Courier Final Draft"/><ParagraphSpec Alignment="Left"/></ElementSettings>
<HeaderAndFooter><Header><Paragraph Type="Header"><Text>Header text</Text></Paragraph></Header></HeaderAndFooter>
<TitlePage><Content><Paragraph Alignment="Center" Type="Text"><Text>The Title</Text></Paragraph><Paragraph Type="Text"><Text>by Someone</Text></Paragraph></Content></TitlePage>
<SmartType><Characters><Character>MAYA</Character></Characters></SmartType>
<Revisions ActiveSet="1"><Revision Color="Blue" ID="1" Mark="*" Name="Blue Rev." Style=""/></Revisions>
<LockedPages><LockedPage PageNumber="1" ParagraphNumber="0"/></LockedPages>
<ScriptNoteDefinitions><ScriptNoteDefinition Color="#FFFF00" ID="1" Marker="N" Name="Note"/></ScriptNoteDefinitions>
<DeletedText><DeletedTextLocation><Text>Removed line</Text></DeletedTextLocation></DeletedText>`;
    const content = `<Paragraph Number="12" StartsNewPage="Yes" Type="Scene Heading"><SceneProperties Length="1 2/8" Page="1" Title="Arrival"/><Text AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="Courier Final Draft" RevisionID="1" Size="12" Style="AllCaps">INT. STATION - NIGHT</Text></Paragraph>
<Paragraph Alignment="Center" Type="General"><Text Style="Bold+Underline">PART ONE</Text></Paragraph>
<Paragraph Type="Character"><Text>MAYA</Text><Text AdornmentStyle="-1"> (CONT'D)</Text></Paragraph>
<Paragraph Type="Dialogue"><Text RevisionID="1">Still </Text><Text Style="Italic">here</Text><Text>.</Text></Paragraph>`;

    expect(plain(parseFdx(fdx(content, sections)))).toEqual([
      { type: "scene-heading", text: "INT. STATION - NIGHT" },
      { type: "general", text: "PART ONE" },
      { type: "character", text: "MAYA (CONT'D)" },
      { type: "dialogue", text: "Still here." },
    ]);
  });

  it("reads CDATA sections, character references, and lowercase element names", () => {
    const xml = `<FinalDraft DocumentType="Script" Version="1"><content>
<paragraph Type="Action"><text><![CDATA[a < b & "c"]]></text></paragraph>
<Paragraph Type="Action"><Text>caf&#233; &#x1F600; &amp; tab&#9;end</Text></Paragraph>
</content></FinalDraft>`;

    expect(plain(parseFdx(xml))).toEqual([
      { type: "action", text: 'a < b & "c"' },
      { type: "action", text: "café 😀 & tab\tend" },
    ]);
  });

  it("returns no paragraphs when the document has no script body", () => {
    expect(parseFdx(`<FinalDraft DocumentType="Script" Version="5"/>`)).toEqual([]);
    expect(parseFdx(fdx(""))).toEqual([]);
    expect(parseFdx(fdx(`<Paragraph Type="Action"><Text>  </Text></Paragraph>`))).toEqual([]);
  });

  it("exports a well-formed document whose attributes survive escaping", () => {
    const xml = serializeFdx([{ id: `a"b'c<d>&e`, type: "action", text: "<b>&amp;</b>" }]);
    const exported = new DOMParser().parseFromString(xml, "application/xml");

    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n')).toBe(true);
    expect(exported.querySelector("parsererror")).toBeNull();
    expect(exported.documentElement.getAttribute("DocumentType")).toBe("Script");
    expect(exported.documentElement.getAttribute("Version")).toBe("3");
    const paragraph = exported.querySelector("Content > Paragraph");
    expect(paragraph?.getAttribute("UUID")).toBe(`a"b'c<d>&e`);
    expect(paragraph?.textContent).toBe("<b>&amp;</b>");
  });

  it("exports carriage returns as line breaks so the text imports back unchanged", () => {
    const xml = serializeFdx([{ id: "a", type: "action", text: "One\r\nTwo\rThree\nFour" }]);

    expect(xml).not.toContain("\r");
    expect(plain(parseFdx(xml))).toEqual([{ type: "action", text: "One\nTwo\nThree\nFour" }]);
  });

  it("round-trips a feature-length script without losing or reordering paragraphs", () => {
    const cycle = ["scene-heading", "action", "character", "parenthetical", "dialogue"] as const;
    const paragraphs = Array.from({ length: 6000 }, (_, index) => ({
      id: `p${index}`,
      type: cycle[index % cycle.length],
      text: `Line ${index} — “quoted” & <angled>`,
    }));

    const imported = parseFdx(decodeFdx(new TextEncoder().encode(serializeFdx(paragraphs))));

    expect(plain(imported)).toEqual(paragraphs.map(({ type, text }) => ({ type, text })));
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

  it("splits styled runs where script notes start and end, keeping each run's style", () => {
    const paragraph: ScreenplayParagraph = {
      id: "p1",
      type: "action",
      text: "She is not alone.",
      styles: [{ start: 7, end: 16, styles: ["bold"] }],
    };
    const xml = serializeFdx([paragraph], undefined, [
      { paragraphId: "p1", start: 4, end: 10, body: "Why?" },
    ]);
    expect(xml).toContain(
      `"><Text>She </Text><ScriptNote><Paragraph><Text>Why?</Text></Paragraph></ScriptNote><Text>is </Text><Text Style="Bold">not</Text><Text Style="Bold"> alone</Text><Text>.</Text></Paragraph>`,
    );
    const { paragraphs, notes } = parseFdxDocument(xml);
    expect(withoutId(paragraphs[0])).toEqual(withoutId(paragraph));
    expect(notes.map(({ start, end, body }) => ({ start, end, body }))).toEqual([
      { start: 4, end: 7, body: "Why?" },
    ]);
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

describe("FDX deleted revision text", () => {
  const deletedDocument = `<?xml version="1.0" encoding="UTF-8"?>
<FinalDraft DocumentType="Script" Version="5">
  <Content>
    <Paragraph Type="Dialogue"><Text>I </Text><DeletedText RevisionID="1">really </DeletedText><Text RevisionID="2">changed my mind.</Text><DeletedText RevisionID="2">never</DeletedText></Paragraph>
    <Paragraph Type="Action"><DeletedText>Gone </DeletedText><Text>Rain.</Text></Paragraph>
  </Content>
  <Revisions ActiveSet="2">
    <Revision Color="Pink" ID="1" Mark="*" Name="Pink Rev." Style=""/>
    <Revision Color="Blue" ID="2" Mark="*" Name="Blue Rev." Style=""/>
  </Revisions>
</FinalDraft>`;

  it("imports deleted runs at their positions without adding them to the text", () => {
    const { paragraphs } = parseFdxDocument(deletedDocument);
    expect(
      paragraphs.map(({ text, revisions, deletions }) => ({ text, revisions, deletions })),
    ).toEqual([
      {
        text: "I changed my mind.",
        revisions: [{ start: 2, end: 18, revision: "2" }],
        deletions: [
          { at: 2, text: "really ", revision: "1" },
          { at: 18, text: "never", revision: "2" },
        ],
      },
      { text: "Rain.", revisions: undefined, deletions: [{ at: 0, text: "Gone ", revision: "" }] },
    ]);
  });

  it("round-trips deleted runs in place through export and re-import", () => {
    const imported = parseFdxDocument(deletedDocument);
    const xml = serializeFdx(imported.paragraphs, undefined, [], imported.revisions);

    expect(xml).toContain(
      '<Text>I </Text><DeletedText RevisionID="1">really </DeletedText><Text RevisionID="2">changed my mind.</Text><DeletedText RevisionID="2">never</DeletedText></Paragraph>',
    );
    expect(xml).toContain("<DeletedText>Gone </DeletedText><Text>Rain.</Text>");
    const reimported = parseFdxDocument(xml);
    const shape = ({ type, text, revisions, deletions }: ScreenplayParagraph) => ({
      type,
      text,
      revisions,
      deletions,
    });
    expect(reimported.paragraphs.map(shape)).toEqual(imported.paragraphs.map(shape));
  });

  it("splits a text run where a deleted run sits inside it", () => {
    const xml = serializeFdx([
      {
        id: "p",
        type: "action",
        text: "Ann waits.",
        revisions: [{ start: 0, end: 10, revision: "2" }],
        deletions: [
          { at: 40, text: "!", revision: "2" },
          { at: 4, text: "still ", revision: "2" },
        ],
      },
    ]);
    expect(xml).toContain(
      '<Text RevisionID="2">Ann </Text><DeletedText RevisionID="2">still </DeletedText><Text RevisionID="2">waits.</Text><DeletedText RevisionID="2">!</DeletedText></Paragraph>',
    );
  });

  it("writes a deleted run before a script note at the same offset, splitting styled text", () => {
    const paragraph: ScreenplayParagraph = {
      id: "p",
      type: "action",
      text: "Ann waits.",
      styles: [{ start: 0, end: 10, styles: ["bold"] }],
      deletions: [{ at: 4, text: "still ", revision: "2" }],
    };
    const xml = serializeFdx([paragraph], undefined, [
      { paragraphId: "p", start: 4, end: 10, body: "Pause." },
    ]);
    expect(xml).toContain(
      '<Text Style="Bold">Ann </Text><DeletedText RevisionID="2">still </DeletedText><ScriptNote><Paragraph><Text>Pause.</Text></Paragraph></ScriptNote><Text Style="Bold">waits.</Text>',
    );
    const [reimported] = parseFdx(xml);
    expect(reimported).toMatchObject({ text: "Ann waits.", deletions: paragraph.deletions });
  });

  it("keeps deleted text of a paragraph whose remaining text is empty", () => {
    const xml = serializeFdx([
      { id: "p", type: "dialogue", text: "", deletions: [{ at: 0, text: "Cut.", revision: "1" }] },
    ]);
    expect(xml).toContain('<Text></Text><DeletedText RevisionID="1">Cut.</DeletedText>');
    expect(parseFdx(xml)[0]).toMatchObject({
      text: "",
      deletions: [{ at: 0, text: "Cut.", revision: "1" }],
    });
  });
});
