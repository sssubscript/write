import { describe, expect, it } from "vitest";
import {
  blankParagraph,
  cycleParagraphType,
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
