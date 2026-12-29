import { useLayoutEffect, useRef, useState } from "react";
import { paragraphEditor } from "../lib/caret";
import { caretRectIn } from "../lib/caret_geometry";
import type { CollaboratorPresence } from "../lib/project";

const caretMirrorStyle = (textarea: HTMLTextAreaElement) => {
  const style = getComputedStyle(textarea);
  return `position:fixed;visibility:hidden;white-space:pre-wrap;overflow-wrap:break-word;width:${textarea.clientWidth}px;font:${style.font};line-height:${style.lineHeight};letter-spacing:${style.letterSpacing};text-transform:${style.textTransform};padding:${style.padding};border:${style.border}`;
};

// Measures where a text offset falls inside a textarea by laying the text out in a hidden mirror.
const caretPosition = (textarea: HTMLTextAreaElement, textBefore: string) => {
  const mirror = document.createElement("div");
  mirror.style.cssText = caretMirrorStyle(textarea);
  mirror.textContent = textBefore;
  const marker = document.createElement("span");
  marker.textContent = "​";
  mirror.append(marker);
  document.body.append(mirror);
  const position = {
    left: textarea.offsetLeft + marker.offsetLeft - textarea.scrollLeft,
    top: textarea.offsetTop + marker.offsetTop - textarea.scrollTop,
  };
  mirror.remove();
  return position;
};

// Positions a caret over a contentEditable paragraph editor, relative to the caret's own
// positioned ancestor. Divides by that ancestor's rendered scale so CSS zoom does not skew it.
const editorCaretPosition = (editor: HTMLElement, origin: HTMLElement, offset: number) => {
  const caret = caretRectIn(editor, offset);
  const bounds = origin.getBoundingClientRect();
  const scale = origin.offsetWidth ? bounds.width / origin.offsetWidth || 1 : 1;
  return {
    left: (caret.left - bounds.left) / scale - origin.clientLeft,
    top: (caret.top - bounds.top) / scale - origin.clientTop,
  };
};

export function RemoteCaret({ presence, text }: { presence: CollaboratorPresence; text: string }) {
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const caret = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    if (!presence.cursor) return;
    const head = Math.min(presence.cursor.head, text.length);
    const editor = paragraphEditor(presence.cursor.paragraphId);
    const origin = caret.current?.offsetParent;
    if (editor && origin instanceof HTMLElement) {
      setPosition(editorCaretPosition(editor, origin, head));
      return;
    }
    const textarea = document.querySelector<HTMLTextAreaElement>(
      `textarea[data-paragraph-id="${CSS.escape(presence.cursor.paragraphId)}"]`,
    );
    if (textarea) setPosition(caretPosition(textarea, text.slice(0, head)));
  }, [presence.cursor, text]);

  return (
    <span
      ref={caret}
      className="remote-caret"
      contentEditable={false}
      style={{ left: position.left, top: position.top, background: presence.author.color }}
      aria-label={`${presence.author.name}'s cursor`}
    >
      <span style={{ background: presence.author.color }}>{presence.author.name}</span>
    </span>
  );
}

/** Draws the pointers of collaborators who are over this page. Pointers without a page are on the first. */
export function RemotePointers({
  presences,
  pageIndex,
}: {
  presences: CollaboratorPresence[];
  pageIndex: number;
}) {
  return presences.map(
    (presence) =>
      presence.pointer &&
      (presence.pointer.page ?? 0) === pageIndex && (
        <span
          className="remote-pointer"
          key={`pointer-${presence.clientId}`}
          style={{
            left: `${presence.pointer.x * 100}%`,
            top: `${presence.pointer.y * 100}%`,
            color: presence.author.color,
          }}
          aria-label={`${presence.author.name}'s pointer`}
        >
          <span style={{ background: presence.author.color }}>{presence.author.name}</span>
        </span>
      ),
  );
}
