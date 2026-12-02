// When Write is embedded, the host page owns every keystroke that doesn't belong to the editor.
// A shortcut belongs to the editor when it's typed inside the editor's shell (portals render
// inside it too), or when nothing has focus and the user last interacted with the editor.

const interactionEvents = ["pointerdown", "click", "focusin"] as const;

const isUnfocusedTarget = (target: EventTarget | null, ownerDocument: Document) =>
  target === null || target === ownerDocument.body || target === ownerDocument.documentElement;

export type EditorScope = {
  /** True when the keyboard event should be handled by this editor. */
  owns: (event: Event) => boolean;
  dispose: () => void;
};

export function createEditorScope(shell: HTMLElement): EditorScope {
  const ownerDocument = shell.ownerDocument;
  const contains = (target: EventTarget | null) => target instanceof Node && shell.contains(target);
  let lastInteractionInside = contains(ownerDocument.activeElement);
  const track = (event: Event) => {
    lastInteractionInside = contains(event.target);
  };
  for (const type of interactionEvents) ownerDocument.addEventListener(type, track, true);
  return {
    owns: (event) =>
      contains(event.target) ||
      (lastInteractionInside && isUnfocusedTarget(event.target, ownerDocument)),
    dispose: () => {
      for (const type of interactionEvents) ownerDocument.removeEventListener(type, track, true);
    },
  };
}
