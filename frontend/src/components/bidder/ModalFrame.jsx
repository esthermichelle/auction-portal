import { useEffect, useRef } from 'react';

/**
 * Accessible modal frame: Escape/backdrop close when dismissible, focus is
 * trapped inside the dialog, moved in on open and restored on close.
 * Callbacks are held in refs so inline handlers do not re-run the effect
 * (and steal focus) on parent re-renders.
 */
export function ModalFrame({
  open,
  onClose,
  dismissible = true,
  children,
  labelledBy,
}) {
  const cardRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);

  onCloseRef.current = onClose;
  dismissibleRef.current = dismissible;

  useEffect(() => {
    if (!open) return undefined;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (!dismissibleRef.current) return;
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }

      if (event.key !== 'Tab' || !cardRef.current) {
        return;
      }

      const focusable = Array.from(
        cardRef.current.querySelectorAll(
          [
            'button:not(:disabled)',
            '[href]',
            'input:not(:disabled)',
            'select:not(:disabled)',
            'textarea:not(:disabled)',
            '[tabindex]:not([tabindex="-1"])',
          ].join(','),
        ),
      );

      if (focusable.length === 0) {
        event.preventDefault();
        cardRef.current.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const isCardOrOutside =
        active === cardRef.current || !cardRef.current.contains(active);

      if (event.shiftKey) {
        if (isCardOrOutside || active === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (isCardOrOutside || active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    const card = cardRef.current;
    if (card) {
      card.setAttribute('tabindex', '-1');
      card.focus();
    }

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (dismissible && event.target === event.currentTarget) {
          onCloseRef.current?.();
        }
      }}
    >
      <div
        className="modal-card"
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
      >
        {children}
      </div>
    </div>
  );
}
