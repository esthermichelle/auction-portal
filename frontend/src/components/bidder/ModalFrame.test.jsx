import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ModalFrame } from './ModalFrame.jsx';

function renderModal({ dismissible = true, onClose = vi.fn() } = {}) {
  const utils = render(
    <div>
      <button type="button">Trigger</button>
      <ModalFrame open onClose={onClose} dismissible={dismissible} labelledBy="t">
        <h2 id="t">Title</h2>
        <input aria-label="Field" />
        <button type="button">Inside</button>
      </ModalFrame>
    </div>,
  );
  return { ...utils, onClose };
}

describe('ModalFrame', () => {
  it('moves focus in once and does not steal it on parent re-render with a new onClose', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <ModalFrame open onClose={onClose} labelledBy="t">
        <input aria-label="Field" />
      </ModalFrame>,
    );
    const field = screen.getByLabelText('Field');
    field.focus();
    expect(document.activeElement).toBe(field);
    // New inline onClose identity (as parents pass) must not re-run effect.
    rerender(
      <ModalFrame open onClose={() => onClose()} labelledBy="t">
        <input aria-label="Field" />
      </ModalFrame>,
    );
    expect(document.activeElement).toBe(field);
  });

  it('wraps Tab from last to first and Shift+Tab from first to last', () => {
    renderModal();
    const field = screen.getByLabelText('Field');
    const inside = screen.getByText('Inside');
    inside.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(field);
    field.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(inside);
  });

  it('ignores Escape and backdrop clicks when not dismissible (submitting)', () => {
    const { onClose } = renderModal({ dismissible: false });
    fireEvent.keyDown(document, { key: 'Escape' });
    const backdrop = screen.getByRole('dialog').parentElement;
    fireEvent.mouseDown(backdrop);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('traps initial Shift+Tab from the dialog card to the last focusable control', () => {
    renderModal();
    const dialog = screen.getByRole('dialog');
    const inside = screen.getByText('Inside');
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(inside);
  });

  it('keeps focus on the dialog when Tab is pressed with no focusable controls', () => {
    render(
      <ModalFrame labelledBy="t" onClose={vi.fn()} open>
        <h2 id="t">Empty</h2>
      </ModalFrame>,
    );
    const dialog = screen.getByRole('dialog');
    expect(document.activeElement).toBe(dialog);
    const event = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(dialog);
  });

  it('closes on Escape when dismissible and restores focus to the trigger', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <div>
        <button type="button">Trigger</button>
        <ModalFrame labelledBy="t" onClose={onClose} open={false}>
          <input aria-label="Field" />
        </ModalFrame>
      </div>,
    );
    const trigger = screen.getByText('Trigger');
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    rerender(
      <div>
        <button type="button">Trigger</button>
        <ModalFrame labelledBy="t" onClose={onClose} open>
          <input aria-label="Field" />
        </ModalFrame>
      </div>,
    );
    expect(document.activeElement).toBe(screen.getByRole('dialog'));

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <div>
        <button type="button">Trigger</button>
        <ModalFrame labelledBy="t" onClose={onClose} open={false}>
          <input aria-label="Field" />
        </ModalFrame>
      </div>,
    );
    expect(document.activeElement).toBe(trigger);
  });
});
