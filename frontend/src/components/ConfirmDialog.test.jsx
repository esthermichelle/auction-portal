import { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog.jsx';

function Harness({ onConfirm, onCancel }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open dialog
      </button>
      <ConfirmDialog
        open={open}
        title="Confirm action?"
        message="Are you sure?"
        confirmLabel="Yes, do it"
        cancelLabel="Cancel"
        onConfirm={() => {
          onConfirm();
          setOpen(false);
        }}
        onCancel={() => {
          onCancel();
          setOpen(false);
        }}
      />
    </div>
  );
}

function renderHarness() {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(<Harness onConfirm={onConfirm} onCancel={onCancel} />);
  return { onConfirm, onCancel };
}

function openDialog() {
  const openButton = screen.getByRole('button', { name: /open dialog/i });
  // A real click/Enter focuses the button first; mirror that so the
  // dialog can capture the element to restore focus to.
  openButton.focus();
  fireEvent.click(openButton);
  // Focus moves into the dialog (non-destructive Cancel button first).
  return waitFor(() =>
    expect(document.activeElement?.textContent).toMatch(/cancel/i),
  ).then(() => openButton);
}

function mockNativeShowModal() {
  const showModal = vi.fn();
  const proto = window.HTMLDialogElement?.prototype;
  if (proto) {
    Object.defineProperty(proto, 'showModal', {
      value: showModal,
      configurable: true,
      writable: true,
    });
  }
  return showModal;
}

describe('ConfirmDialog', () => {
  it('Escape (fallback path) invokes onCancel exactly once and restores focus', async () => {
    const { onCancel, onConfirm } = renderHarness();
    const openButton = await openDialog();

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText('Confirm action?')).toBeNull());
    expect(document.activeElement).toBe(openButton);
  });

  it('native cancel event invokes onCancel exactly once', async () => {
    const { onCancel, onConfirm } = renderHarness();
    await openDialog();

    fireEvent(
      screen.getByRole('dialog'),
      new window.Event('cancel', { bubbles: true, cancelable: true }),
    );

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText('Confirm action?')).toBeNull());
  });

  it('Cancel button invokes onCancel exactly once', async () => {
    const { onCancel, onConfirm } = renderHarness();
    await openDialog();

    fireEvent.click(screen.getByRole('button', { name: /^cancel$/i }));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText('Confirm action?')).toBeNull());
  });

  it('Confirm button invokes onConfirm exactly once', async () => {
    const { onCancel, onConfirm } = renderHarness();
    await openDialog();

    fireEvent.click(screen.getByRole('button', { name: /yes, do it/i }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText('Confirm action?')).toBeNull());
  });

  it('with native showModal, keydown Escape does not double-cancel; native cancel fires onCancel once', async () => {
    const showModal = mockNativeShowModal();
    const { onCancel, onConfirm } = renderHarness();
    const openButton = screen.getByRole('button', { name: /open dialog/i });
    openButton.focus();
    fireEvent.click(openButton);

    // The native modal path was used.
    await waitFor(() => expect(showModal).toHaveBeenCalled());
    expect(document.querySelector('dialog.confirm-dialog-element')).toBeTruthy();

    // Keydown Escape must NOT invoke onCancel (native cancel handles it).
    fireEvent.keyDown(document.querySelector('dialog.confirm-dialog-element'), { key: 'Escape' });
    expect(onCancel).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();

    // The native cancel event fires the cancel path exactly once.
    fireEvent(
      document.querySelector('dialog.confirm-dialog-element'),
      new window.Event('cancel', { bubbles: true, cancelable: true }),
    );
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText('Confirm action?')).toBeNull());
  });
});
