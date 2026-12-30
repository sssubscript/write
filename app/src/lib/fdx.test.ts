import { describe, expect, it } from "vitest";
import {
  blankParagraph,
  cycleParagraphType,
  decodeFdx,
  nextParagraphType,
  paragraphTypes,
  parseFdx,
  parseFdxDocument,
  type ScreenplayParagraph,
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
    const xml = serializeFdx(imported.paragraphs, imported.revisions);

    expect(xml).toContain(
      '<Text>I </Text><Text RevisionID="2">changed my</Text><Text> mind.</Text>',
    );
    expect(xml).toContain('<Revisions ActiveSet="2">');
    const reimported = parseFdxDocument(xml);
    expect(reimported.revisions).toEqual(imported.revisions);
    expect(
      reimported.paragraphs.map(({ type, text, revisions }) => ({ type, text, revisions })),
    ).toEqual(imported.paragraphs.map(({ type, text, revisions }) => ({ type, text, revisions })));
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

  it("imports other Final Draft element types and untyped paragraphs as Action", () => {
    const types = ["New Act", "End of Act", "Lyrics", "Cast List", "Outline 1", "Outline Body"];
    const xml = fdx(
      [...types.map((type) => `<Paragraph Type="${type}"><Text>${type} text</Text></Paragraph>`)]
        .concat(`<Paragraph><Text>No type</Text></Paragraph>`)
        .join("\n"),
    );

    expect(plain(parseFdx(xml))).toEqual(
      [...types.map((type) => `${type} text`), "No type"].map((text) => ({
        type: "action",
        text,
      })),
    );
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
    const xml = serializeFdx(imported.paragraphs, imported.revisions);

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
