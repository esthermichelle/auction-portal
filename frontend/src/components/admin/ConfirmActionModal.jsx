import React, { useId, useState } from 'react';
import { ModalFrame } from '../ModalFrame.jsx';

export function ConfirmActionModal({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  tone = 'danger',
  requireReason = false,
  showReason = false,
  showEndTime = false,
  endTimeRequired = false,
  submitting = false,
  error = '',
  onCancel,
  onConfirm,
}) {
  const headingId = useId();
  const [reason, setReason] = useState('');
  const [endTime, setEndTime] = useState('');
  const [localError, setLocalError] = useState('');

  if (!open) return null;

  function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;

    const trimmedReason = reason.trim();
    if (requireReason && !trimmedReason) {
      setLocalError('Reason is required.');
      return;
    }
    if (trimmedReason.length > 500) {
      setLocalError('Reason must be 500 characters or fewer.');
      return;
    }
    if (showEndTime && endTimeRequired && !endTime) {
      setLocalError('A new end date and time is required.');
      return;
    }

    let newEndTime;
    if (showEndTime && endTime) {
      const parsedEndTime = new Date(endTime);
      if (Number.isNaN(parsedEndTime.getTime())) {
        setLocalError('Enter a valid new end date and time.');
        return;
      }
      newEndTime = parsedEndTime.toISOString();
    }

    setLocalError('');
    onConfirm?.({ reason: trimmedReason, newEndTime });
  }

  return (
    <ModalFrame
      open={open}
      onClose={onCancel}
      dismissible={!submitting}
      labelledBy={headingId}
    >
      <h2 id={headingId}>{title}</h2>
      {description && <p className="table-sub">{description}</p>}
      <form
        onSubmit={handleSubmit}
        className="admin-confirm-form"
        aria-busy={submitting}
      >
        {showEndTime && (
          <label className="admin-field">
            <span>New end time{endTimeRequired ? ' *' : ' (optional)'}</span>
            <input
              type="datetime-local"
              value={endTime}
              disabled={submitting}
              onChange={(event) => {
                setEndTime(event.target.value);
                setLocalError('');
              }}
            />
          </label>
        )}
        {(showReason || requireReason) && (
          <label className="admin-field">
            <span>Reason{requireReason ? ' *' : ' (optional)'}</span>
            <textarea
              rows={3}
              maxLength={500}
              value={reason}
              disabled={submitting}
              placeholder="Enter justification (max 500 characters)"
              onChange={(event) => {
                setReason(event.target.value);
                setLocalError('');
              }}
            />
          </label>
        )}
        {localError && (
          <p className="alert alert--error" role="alert">
            {localError}
          </p>
        )}
        {error && (
          <p className="alert alert--error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="btn btn--outline"
            onClick={onCancel}
            disabled={submitting}
          >
            Cancel
          </button>
          <button
            type="submit"
            className={`btn ${tone === 'danger' ? 'btn--danger' : tone === 'gold' ? 'btn--gold' : 'btn--primary'}`}
            disabled={submitting}
          >
            {submitting ? 'Processing…' : confirmLabel}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}
