import { IconInfoCircle } from '@tabler/icons-react';
import type { ReactNode } from 'react';

/**
 * A title or label whose help text shows only after a 2-second hover or keyboard focus (lib/hoverHints.ts), in place
 * of a paragraph on the screen (you, 2026-12-06), marked by a small (i) so it is found. data-hint, not title, so a short
 * help text also waits the 2 seconds and shows on keyboard focus.
 */
export function Hint({ text, children, className = '' }: { text: string; children?: ReactNode; className?: string }) {
  return (
    <span className={`hint-anchor ${className}`} data-hint={text} aria-description={text} tabIndex={0}>
      {children}
      <IconInfoCircle size={13} className="hint-mark" aria-hidden />
    </span>
  );
}

/** A dialog's onOpenAutoFocus: focus starts on its first control, as before its title got an (i), not on the (i). */
export function focusPastHint(e: Event) {
  const first = [
    ...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(
      'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"]):not(.hint-anchor)',
    ),
  ].find((el) => el.getClientRects().length > 0); // a hidden file input is not a start
  if (!first) return;
  e.preventDefault();
  first.focus();
}
