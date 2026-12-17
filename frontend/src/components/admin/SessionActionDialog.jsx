import React, { useId, useState, useRef } from 'react';
import { ModalFrame } from '../ModalFrame.jsx';
import * as api from '../../api/admin.js';
import { dateText } from './sessionDisplay.js';

export const actions = {
  approve: {
    title: 'Approve session',
    info: 'This schedules the auction for its listed start time.',
    run: api.approveSession,
    done: 'Session approved.',
  },
  return: {
    title: 'Return to seller',
    info: 'This returns the session to Draft. Explain what the seller should change.',
    reason: true,
    run: api.returnSession,
    done: 'Session returned to the seller.',
  },
  join: {
    title: 'Join monitoring',
    info: 'Add your account to the session monitors.',
    run: api.joinSessionMonitoring,
    done: 'You are monitoring this session.',
  },
  leave: {
    title: 'Leave monitoring',
    info: 'Remove your account from the session monitors.',
    run: api.leaveSessionMonitoring,
    done: 'You are no longer monitoring this session.',
  },
  suspend: {
    title: 'Suspend bidding',
    info: 'Bidders cannot place new bids until the session resumes.',
    reason: true,
    run: api.suspendSession,
    done: 'Bidding suspended.',
  },
  resume: {
    title: 'Resume bidding',
    info: 'Bidding will reopen immediately.',
    time: true,
    run: api.resumeSession,
    done: 'Bidding resumed.',
  },
  extend: {
    title: 'Extend end time',
    info: 'This changes the deadline and keeps the current session status.',
    time: true,
    reason: true,
    run: api.extendSession,
    done: 'End time extended.',
  },
  cancel: {
    title: 'Cancel session',
    info: 'This cancels the auction and its active listings. Eligible deposits still need refund processing. This cannot be undone here.',
    reason: true,
    run: api.cancelSession,
    done: 'Session cancelled.',
  },
};

export default function SessionActionDialog({
  session,
  action,
  onClose,
  onComplete,
}) {
  const title = useId();
  const config = actions[action];
  const [reason, setReason] = useState('');
  const [time, setTime] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(false);
  const end = Date.parse(session.endTime);
  const required =
    action === 'extend' || (action === 'resume' && end <= Date.now());
  async function submit(event) {
    event.preventDefault();
    if (lock.current || reload) return;
    const clean = reason.trim();
    if (config.reason && !clean) return setError('Enter a reason.');
    const date = new Date(time);
    if (
      config.time &&
      ((!time && (action === 'extend' || end <= Date.now())) ||
        (time && !(date.getTime() > Math.max(Date.now(), end))))
    )
      return setError('Choose a future time later than the current end time.');
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const id = session.sessionId;
      if (config.time)
        await config.run(id, {
          newEndTime: time ? date.toISOString() : undefined,
          reason: clean || undefined,
        });
      else if (config.reason) await config.run(id, clean);
      else await config.run(id);
      onComplete(config.done);
    } catch (e) {
      lock.current = false;
      setBusy(false);
      const uncertain = !e.status || e.status >= 500;
      setReload(uncertain || [404, 409].includes(e.status));
      setError(
        uncertain
          ? 'Could not confirm the outcome. Check the latest session before trying again.'
          : e.message || 'Unable to update this session.',
      );
    }
  }
  return (
    <ModalFrame open labelledBy={title} onClose={onClose} dismissible={!busy}>
      <form onSubmit={submit} aria-busy={busy}>
        <h2 id={title}>
          {config.title} · #{session.sessionId}
        </h2>
        <p>{config.info}</p>
        {config.time && (
          <>
            <p>Current end in Cairo · {dateText(session.endTime)}</p>
            <label>
              New end time ({Intl.DateTimeFormat().resolvedOptions().timeZone})
              {!required && ' · optional'}
              <input
                type="datetime-local"
                required={required}
                disabled={busy || reload}
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
            </label>
            {time && <p role="status">New end in Cairo · {dateText(time)}</p>}
          </>
        )}
        {(config.reason || config.time) && (
          <label>
            Reason{!config.reason && ' (optional)'}
            <textarea
              rows={3}
              required={config.reason}
              disabled={busy || reload}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        )}
        {error && (
          <p className="admin-error" role="alert">
            {error}
          </p>
        )}
        <div className="as-actions">
          <button
            type="button"
            className="admin-secondary-button"
            disabled={busy}
            onClick={onClose}
          >
            Go back
          </button>
          {reload ? (
            <button
              type="button"
              className="admin-secondary-button"
              onClick={() => onComplete('')}
            >
              Reload session
            </button>
          ) : (
            <button
              className="admin-secondary-button"
              data-action={action}
              type="submit"
              disabled={busy}
            >
              {busy ? 'Saving…' : config.title}
            </button>
          )}
        </div>
      </form>
    </ModalFrame>
  );
}
