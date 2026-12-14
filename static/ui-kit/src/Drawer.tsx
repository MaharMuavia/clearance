import * as Dialog from '@radix-ui/react-dialog';
import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Icon } from './Icon';

/**
 * A panel that slides in from the right, with focus kept inside it and Escape to close.
 *
 * Two things here are shaped by where the app runs. The backdrop is a plain element, because
 * Radix's own overlay locks scrolling by injecting a style tag, which the Custom UI content
 * security policy does not allow. And the panel's content starts level with whatever opened
 * it (`anchorY`), because the app's frame is as tall as its content and the host page does
 * the scrolling: content pinned to the top of the frame could be far off screen.
 */
export function Drawer({ open, onClose, title, anchorY = 0, children }: { open: boolean; onClose: () => void; title: string; anchorY?: number; children: ReactNode }) {
  const body = useRef<HTMLDivElement | null>(null);
  /** What had focus when the drawer opened. Focus goes back to it on close, so a keyboard user carries on from where they were. */
  const opener = useRef<HTMLElement | null>(null);
  const [offset, setOffset] = useState(0);

  useLayoutEffect(() => {
    if (!open) return;
    const height = body.current?.offsetHeight ?? 0;
    const room = document.documentElement.clientHeight - height - 48;
    setOffset(Math.max(0, Math.min(anchorY - 96, room)));
  }, [open, anchorY, children]);

  return (
    <Dialog.Root open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <Dialog.Portal>
        <div className="ck-backdrop" />
        <Dialog.Content
          className="ck-drawer"
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          }}
          onCloseAutoFocus={(event) => {
            if (opener.current !== null && opener.current.isConnected) {
              event.preventDefault();
              opener.current.focus();
            }
          }}
        >
          <div ref={body} className="ck-stack" style={{ marginTop: offset }}>
            <div className="ck-row between top">
              <Dialog.Title className="ck-heading">{title}</Dialog.Title>
              <Dialog.Close className="ck-button quiet" aria-label="Close">
                <Icon name="close" />
              </Dialog.Close>
            </div>
            {children}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
