import { describe, expect, it } from "vitest";
import { avatarInitial } from "./avatar_initial";

describe("avatarInitial", () => {
  it("upper-cases the first letter of a plain name", () => {
    expect(avatarInitial("zed")).toBe("Z");
  });

  it("keeps an emoji surrogate pair whole", () => {
    expect(avatarInitial("😀 Zed")).toBe("😀");
  });

  it("keeps a multi-code-point emoji whole", () => {
    expect(avatarInitial("👩🏽‍💻 Ada")).toBe("👩🏽‍💻");
  });

  it("keeps a decomposed accent with its letter", () => {
    expect(avatarInitial("élise")).toBe("É");
  });

  it("skips leading whitespace and returns nothing for an empty name", () => {
    expect(avatarInitial("  bo")).toBe("B");
    expect(avatarInitial("")).toBe("");
  });
});
