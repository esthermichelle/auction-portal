import { ModalFrame } from './ModalFrame.jsx';
import { formatMoney } from '../../utils/format.js';

export function RegistrationModal({
  open,
  onClose,
  session,
  evaluation,
  submitting,
  error,
  onConfirm,
  readOnly = false,
}) {
  if (!open || !session) return null;

  const depositLabel =
    session.depositRequired != null
      ? formatMoney(session.depositRequired)
      : '—';

  return (
    <ModalFrame
      open={open}
      onClose={onClose}
      dismissible={!submitting}
      labelledBy="registration-modal-title"
    >
      <h2 id="registration-modal-title">Register for session</h2>
      <p className="table-sub">{session.title}</p>

      <dl className="detail-grid">
        <div>
          <dt>Required refundable deposit</dt>
          <dd>{depositLabel}</dd>
        </div>
        <div>
          <dt>Session status</dt>
          <dd>{session.status}</dd>
        </div>
      </dl>

      <h3>Eligibility results</h3>
      {evaluation ? (
        <ul className="eligibility-list">
          {evaluation.checks.map((check) => (
            <li
              key={check.key}
              className={check.passed ? 'is-pass' : 'is-fail'}
            >
              <span className="eligibility-check" aria-hidden="true">
                {check.passed ? '✓' : '✗'}
              </span>
              <span className="visually-hidden">
                {check.passed ? 'Passed: ' : 'Failed: '}
              </span>
              {check.reason}
            </li>
          ))}
        </ul>
      ) : (
        <p className="table-sub">Eligibility has not been evaluated.</p>
      )}

      {!evaluation?.eligible ? (
        <p className="alert alert--error" role="alert">
          You are not eligible to register for this session.
        </p>
      ) : null}

      {error ? (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="modal-actions">
        <button
          type="button"
          className="btn btn--outline"
          onClick={onClose}
          disabled={submitting}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn btn--primary"
          disabled={readOnly || !evaluation?.eligible || submitting}
          onClick={onConfirm}
        >
          {submitting ? 'Registering…' : 'Confirm Registration'}
        </button>
      </div>
    </ModalFrame>
  );
}
