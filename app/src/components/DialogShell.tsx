import * as Dialog from "@radix-ui/react-dialog";
import type { ReactNode } from "react";

/** The editor's standard dialog: title, description, body, then a close and a primary button. */
export function DialogShell({
  open,
  onOpenChange,
  portalRoot,
  className = "dialog-content",
  title,
  description,
  closeLabel = "Cancel",
  actionLabel,
  onAction,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  portalRoot: HTMLElement | null;
  className?: string;
  title: ReactNode;
  description: ReactNode;
  closeLabel?: string;
  actionLabel: string;
  onAction: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal container={portalRoot}>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className={className}>
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description>{description}</Dialog.Description>
          {children}
          <div className="dialog-actions">
            <Dialog.Close asChild>
              <button className="quiet-button" type="button">
                {closeLabel}
              </button>
            </Dialog.Close>
            <button className="share-button" type="button" onClick={onAction}>
              {actionLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
