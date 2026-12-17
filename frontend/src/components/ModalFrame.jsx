import { useEffect, useRef } from 'react';

/** Accessible modal frame shared by the bidder and seller dashboards. */
export function ModalFrame({ open, onClose, dismissible = true, children, labelledBy }) {
  const cardRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);
  onCloseRef.current = onClose;
  dismissibleRef.current = dismissible;

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (!dismissibleRef.current) return;
        event.preventDefault(); onCloseRef.current?.(); return;
      }
      if (event.key !== 'Tab' || !cardRef.current) return;
      const focusable = Array.from(cardRef.current.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'));
      if (!focusable.length) { event.preventDefault(); cardRef.current.focus(); return; }
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      const outside = document.activeElement === cardRef.current || !cardRef.current.contains(document.activeElement);
      if (event.shiftKey ? outside || document.activeElement === first : outside || document.activeElement === last) {
        event.preventDefault(); (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    cardRef.current?.setAttribute('tabindex', '-1'); cardRef.current?.focus();
    return () => { document.removeEventListener('keydown', onKeyDown); previous?.focus?.(); };
  }, [open]);

  if (!open) return null;
  return <div className="modal-backdrop" onMouseDown={(event) => { if (dismissible && event.target === event.currentTarget) onCloseRef.current?.(); }}>
    <div className="modal-card" ref={cardRef} role="dialog" aria-modal="true" aria-labelledby={labelledBy}>{children}</div>
  </div>;
}
