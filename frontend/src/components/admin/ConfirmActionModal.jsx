import React, { useId, useState } from "react";
import { ModalFrame } from "../ModalFrame.jsx";
export function ConfirmActionModal({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  tone = "danger",
  requireReason = false,
  showReason = false,
  showEndTime = false,
  endTimeRequired = false,
  submitting = false,
  error = "",
  onCancel,
  onConfirm,
}) {
  const headingId = useId();
  const [reason, setReason] = useState("");
  const [end, setEnd] = useState("");
  const [localError, setLocalError] = useState("");
  if (!open) return null;
  function submit(e) {
    e.preventDefault();
    if (submitting) return;
    const value = reason.trim();
    if (requireReason && !value) {
      setLocalError("Reason is required.");
      return;
    }
    if (value.length > 500) {
      setLocalError("Reason must be 500 characters or fewer.");
      return;
    }
    if (showEndTime && endTimeRequired && !end) {
      setLocalError("A new end date and time is required.");
      return;
    }
    setLocalError("");
    onConfirm?.({
      reason: value,
      newEndTime: end ? new Date(end).toISOString() : undefined,
    });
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
        onSubmit={submit}
        className="admin-confirm-form"
        aria-busy={submitting}
      >
        {showEndTime && (
          <label className="admin-field">
            <span>New end time{endTimeRequired ? " *" : " (optional)"}</span>
            <input
              type="datetime-local"
              value={end}
              disabled={submitting}
              onChange={(e) => {
                setEnd(e.target.value);
                setLocalError("");
              }}
            />
          </label>
        )}
        {(showReason || requireReason) && (
          <label className="admin-field">
            <span>Reason{requireReason ? " *" : " (optional)"}</span>
            <textarea
              rows={3}
              maxLength={500}
              value={reason}
              disabled={submitting}
              placeholder="Enter justification (max 500 characters)"
              onChange={(e) => {
                setReason(e.target.value);
                setLocalError("");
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
            className={`btn ${tone === "danger" ? "btn--danger" : tone === "gold" ? "btn--gold" : "btn--primary"}`}
            disabled={submitting}
          >
            {submitting ? "Processing…" : confirmLabel}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}
