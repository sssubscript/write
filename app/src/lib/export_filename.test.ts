import { describe, expect, it } from "vitest";
import { exportFilename } from "./export_filename";

describe("exportFilename", () => {
  it("keeps accented Latin letters", () => {
    expect(exportFilename("Amélie", "fdx")).toBe("Amélie.fdx");
    expect(exportFilename("Señor Ñandú", "fdx")).toBe("Señor-Ñandú.fdx");
  });

  it("keeps non-Latin scripts", () => {
    expect(exportFilename("東京物語", "subscript")).toBe("東京物語.subscript");
    expect(exportFilename("नमस्ते दुनिया", "fdx")).toBe("नमस्ते-दुनिया.fdx");
  });

  it("composes decomposed accents", () => {
    expect(exportFilename("Amélie", "fdx")).toBe("Amélie.fdx");
  });

  it("replaces filename-unsafe characters and trims separators", () => {
    expect(exportFilename('  ../a/b\\c:d*e?"f<g>h|  ', "fdx")).toBe("a-b-c-d-e-f-g-h.fdx");
    expect(exportFilename("Draft 2!", "fdx")).toBe("Draft-2.fdx");
  });

  it("falls back when nothing usable remains", () => {
    expect(exportFilename("", "fdx")).toBe("screenplay.fdx");
    expect(exportFilename("?!/", "subscript")).toBe("screenplay.subscript");
  });
});
