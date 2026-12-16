import { useEffect, useId, useRef } from 'react';

/**
 * Accessible confirmation dialog built on the native <dialog> element:
 * showModal() traps focus and makes the background inert, Escape fires
 * `cancel`, and focus is restored to the element that opened the dialog.
 */
export function ConfirmDialog({
  open,
  title = 'Are you sure?',
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
}) {
  const titleId = useId();
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);
  const previouslyFocusedRef = useRef(null);
  const wasOpenRef = useRef(false);
  // True only when the dialog was opened via native showModal(); the
  // manual Escape fallback below must stay silent in that case because
  // the browser already fires the native `cancel` event for Escape.
  const nativeModalRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    if (open) {
      if (!wasOpenRef.current) {
        previouslyFocusedRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
      }
      wasOpenRef.current = true;
      if (!dialog.open) {
        nativeModalRef.current = false;
        if (typeof dialog.showModal === 'function') {
          try {
            dialog.showModal();
            nativeModalRef.current = true;
          } catch {
            dialog.setAttribute('open', '');
          }
        } else {
          dialog.setAttribute('open', '');
        }
      }
      cancelRef.current?.focus();
    } else if (dialog.open) {
      nativeModalRef.current = false;
      if (typeof dialog.close === 'function') {
        try {
          dialog.close();
        } catch {
          dialog.removeAttribute('open');
        }
      } else {
        dialog.removeAttribute('open');
      }
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        previouslyFocusedRef.current?.focus?.();
        previouslyFocusedRef.current = null;
      }
    }

    return undefined;
  }, [open]);

  // Restore focus if unmounted while open.
  useEffect(
    () => () => {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        previouslyFocusedRef.current?.focus?.();
      }
    },
    [],
  );

  function handleCancel(event) {
    // Native Escape handling: stop the default close and let React state
    // (via onCancel) drive closing so focus restoration runs consistently.
    event.preventDefault();
    onCancel?.();
  }

  function handleKeyDown(event) {
    // Fallback only: with a native modal the browser fires `cancel` for
    // Escape, and handling it here too would invoke onCancel twice.
    if (event.key === 'Escape' && !nativeModalRef.current) {
      event.preventDefault();
      onCancel?.();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="confirm-dialog-element"
      aria-labelledby={titleId}
      onCancel={handleCancel}
      onKeyDown={handleKeyDown}
    >
      {open ? (
        <div className="confirm-dialog">
          <h2 id={titleId}>{title}</h2>
          {message ? <p>{message}</p> : null}
          <div className="confirm-actions">
            <button
              type="button"
              ref={cancelRef}
              className="secondary"
              onClick={onCancel}
            >
              {cancelLabel}
            </button>
            <button type="button" className="danger" onClick={onConfirm}>
              {confirmLabel}
            </button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
