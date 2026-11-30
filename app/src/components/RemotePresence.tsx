import { useLayoutEffect, useState } from "react";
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

export function RemoteCaret({ presence, text }: { presence: CollaboratorPresence; text: string }) {
  const [position, setPosition] = useState({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!presence.cursor) return;
    const textarea = document.querySelector<HTMLTextAreaElement>(
      `textarea[data-paragraph-id="${CSS.escape(presence.cursor.paragraphId)}"]`,
    );
    if (textarea) setPosition(caretPosition(textarea, text.slice(0, presence.cursor.head)));
  }, [presence.cursor, text]);

  return (
    <span
      className="remote-caret"
      contentEditable={false}
      style={{ left: position.left, top: position.top, background: presence.author.color }}
      aria-label={`${presence.author.name}'s cursor`}
    >
      <span style={{ background: presence.author.color }}>{presence.author.name}</span>
    </span>
  );
}

export function RemotePointers({ presences }: { presences: CollaboratorPresence[] }) {
  return presences.map(
    (presence) =>
      presence.pointer && (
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
