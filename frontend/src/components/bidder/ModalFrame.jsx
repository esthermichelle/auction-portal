import { useEffect, useRef } from 'react';

/**
 * Accessible modal frame: Escape closes the modal, focus is moved into the
 * dialog on open and restored on close, and the backdrop click closes it.
 */
export function ModalFrame({
  open,
  onClose,
  children,
  labelledBy,
}) {
  const cardRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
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
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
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
