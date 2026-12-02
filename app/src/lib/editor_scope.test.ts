import { afterEach, describe, expect, it } from "vitest";
import { createEditorScope } from "./editor_scope";

const keydown = (target: EventTarget) => {
  const event = new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true });
  let owned: boolean | undefined;
  const listener = (e: Event) => {
    owned = scopes.at(-1)?.owns(e);
  };
  window.addEventListener("keydown", listener);
  target.dispatchEvent(event);
  window.removeEventListener("keydown", listener);
  return owned;
};

let scopes: ReturnType<typeof createEditorScope>[] = [];

const setup = () => {
  const shell = document.createElement("div");
  const field = document.createElement("textarea");
  shell.append(field);
  const hostField = document.createElement("div");
  hostField.contentEditable = "true";
  const hostButton = document.createElement("button");
  document.body.append(shell, hostField, hostButton);
  const scope = createEditorScope(shell);
  scopes.push(scope);
  return { shell, field, hostField, hostButton, scope };
};

afterEach(() => {
  for (const scope of scopes) scope.dispose();
  scopes = [];
  document.body.replaceChildren();
});

describe("editor scope", () => {
  it("owns keys typed inside the editor shell", () => {
    const { field } = setup();
    expect(keydown(field)).toBe(true);
  });

  it("leaves keys typed into host page elements to the host", () => {
    const { hostField, hostButton } = setup();
    expect(keydown(hostField)).toBe(false);
    expect(keydown(hostButton)).toBe(false);
  });

  it("owns unfocused keys only after the user last interacted with the editor", () => {
    const { shell, hostButton } = setup();
    expect(keydown(document.body)).toBe(false);
    shell.click();
    expect(keydown(document.body)).toBe(true);
    hostButton.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(keydown(document.body)).toBe(false);
  });

  it("stops tracking interactions once disposed", () => {
    const { shell, scope } = setup();
    scope.dispose();
    shell.click();
    expect(keydown(document.body)).toBe(false);
  });
});
