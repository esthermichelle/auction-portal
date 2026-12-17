import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import * as api from '../api/adminReference.js';
import { getErrorMessage } from '../api/client.js';
import { ModalFrame } from '../components/ModalFrame.jsx';
import {
  ErrorBlock,
  Field,
  PageControls,
  PageHeading,
  usePagedRecords,
} from '../components/admin/adminGovernanceShared.jsx';

const TYPES = {
  sites: {
    title: 'Storage sites',
    singular: 'storage site',
    id: 'yardId',
    name: 'yardName',
    nameLabel: 'Yard name',
    extra: 'location',
    extraLabel: 'Location',
    extraRequired: true,
  },
  bodies: {
    title: 'Government bodies',
    singular: 'government body',
    id: 'bodyId',
    name: 'bodyName',
    nameLabel: 'Body name',
    extra: 'contactInformation',
    extraLabel: 'Contact information',
    extraRequired: false,
  },
};

function ReferenceDialog({ kind, mode, record, onClose, onSaved }) {
  const config = TYPES[kind];
  const heading = useId();
  const [current, setCurrent] = useState(mode === 'create' ? {} : null);
  const [form, setForm] = useState({ name: '', extra: '' });
  const [readError, setReadError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [revision, setRevision] = useState(0);
  const lock = useRef(false);
  const identifier = record?.[config.id];
  useEffect(() => {
    if (mode === 'create') return;
    const controller = new AbortController();
    api
      .fetchReferenceRecord(kind, identifier, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        const row = result?.storageSite ?? result?.governmentBody ?? result;
        if (String(row?.[config.id]) !== String(identifier))
          throw new Error('Unexpected reference record.');
        setCurrent(row);
        setForm({
          name: row[config.name] ?? '',
          extra: row[config.extra] ?? '',
        });
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          setReadError(getErrorMessage(err, 'Unable to load record.'));
      });
    return () => controller.abort();
  }, [config, identifier, kind, mode, revision]);
  function retryRead() {
    setCurrent(null);
    setReadError('');
    setRevision((n) => n + 1);
  }
  async function save(event) {
    event.preventDefault();
    if (lock.current || stale || !current) return;
    if (
      mode !== 'delete' &&
      (!form.name.trim() || (config.extraRequired && !form.extra.trim()))
    ) {
      setError('Complete the required fields.');
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const payload = {
        [config.name]: form.name.trim(),
        [config.extra]: form.extra.trim() || (config.extraRequired ? '' : null),
      };
      if (mode === 'create') await api.createReferenceRecord(kind, payload);
      else if (mode === 'edit')
        await api.updateReferenceRecord(kind, identifier, payload);
      else await api.deleteReferenceRecord(kind, identifier);
    } catch (err) {
      setError(
        err.status === 409 && mode === 'delete'
          ? 'This record cannot be deleted while other records reference it.'
          : getErrorMessage(err),
      );
      setStale(
        !err.status ||
          err.status >= 500 ||
          err.status === 404 ||
          err.status === 409,
      );
      lock.current = false;
      setBusy(false);
      return;
    }
    onSaved(
      `${config.nameLabel} ${mode === 'create' ? 'created' : mode === 'edit' ? 'updated' : 'deleted'}.`,
    );
  }
  return (
    <ModalFrame open labelledBy={heading} onClose={onClose} dismissible={!busy}>
      <h2 id={heading}>
        {mode === 'create' ? 'Create' : mode === 'edit' ? 'Edit' : 'Delete'}{' '}
        {config.singular}
      </h2>
      {readError ? (
        <ErrorBlock error={readError} retry={retryRead} />
      ) : !current ? (
        <p role="status">Loading record…</p>
      ) : (
        <form className="ag-form" onSubmit={save} aria-busy={busy}>
          {mode === 'delete' ? (
            <p>
              Permanently delete <strong>{current[config.name]}</strong> (#
              {identifier})? Records that are in use cannot be deleted.
            </p>
          ) : (
            <>
              <Field name={config.nameLabel}>
                <input
                  value={form.name}
                  required
                  maxLength={150}
                  disabled={busy || stale}
                  onChange={(e) =>
                    setForm((v) => ({ ...v, name: e.target.value }))
                  }
                />
              </Field>
              <Field
                name={
                  config.extraLabel +
                  (config.extraRequired ? '' : ' (optional)')
                }
              >
                <textarea
                  rows={3}
                  value={form.extra}
                  required={config.extraRequired}
                  disabled={busy || stale}
                  onChange={(e) =>
                    setForm((v) => ({ ...v, extra: e.target.value }))
                  }
                />
              </Field>
            </>
          )}
          {error && (
            <ErrorBlock
              error={
                error +
                (stale ? ' Reload the records before trying again.' : '')
              }
            />
          )}
          <div className="ag-form-actions">
            <button
              type="button"
              className="admin-secondary-button"
              disabled={busy}
              onClick={stale ? () => onSaved('') : onClose}
            >
              {stale ? 'Reload records' : 'Cancel'}
            </button>
            {!stale && (
              <button
                type="submit"
                className={
                  mode === 'delete'
                    ? 'admin-secondary-button ag-danger'
                    : 'ag-primary'
                }
                disabled={busy}
              >
                {busy
                  ? 'Saving…'
                  : mode === 'delete'
                    ? 'Confirm deletion'
                    : 'Save'}
              </button>
            )}
          </div>
        </form>
      )}
      {!current && (
        <div className="ag-form-actions">
          <button
            type="button"
            className="admin-secondary-button"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      )}
    </ModalFrame>
  );
}

export default function AdminReferenceDataPage() {
  const [kind, setKind] = useState('sites');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');
  const config = TYPES[kind];
  const read = useCallback(
    async (options) => {
      const response = await api.fetchReferenceRecords(kind, options);
      if (Array.isArray(response)) {
        return {
          data: response,
          pagination: {
            totalItems: response.length,
            totalPages: 1,
            hasPrevPage: false,
            hasNextPage: false,
          },
        };
      }
      if (Array.isArray(response?.items) && response.pagination)
        return { data: response.items, pagination: response.pagination };
      return response;
    },
    [kind],
  );
  const { result, error, loading, refresh } = usePagedRecords(
    read,
    kind,
    page,
    setPage,
  );
  function switchKind(value) {
    setKind(value);
    setPage(1);
    setNotice('');
  }
  return (
    <section className="ag-panel">
      <PageHeading
        title="Reference data"
        description="Maintain the government bodies and storage locations used by sellers and auction lots."
      >
        <button
          type="button"
          className="ag-primary"
          onClick={() => setDialog({ mode: 'create' })}
        >
          Add {config.singular}
        </button>
      </PageHeading>
      <div className="ag-tabs" role="group" aria-label="Reference data type">
        {Object.entries(TYPES).map(([value, type]) => (
          <button
            type="button"
            key={value}
            aria-pressed={kind === value}
            onClick={() => switchKind(value)}
          >
            {type.title}
          </button>
        ))}
      </div>
      {notice && (
        <p className="ag-notice" role="status">
          {notice}
        </p>
      )}
      <div className="ag-filters">
        <button
          className="admin-secondary-button"
          type="button"
          disabled={loading}
          onClick={() => {
            setNotice('');
            refresh();
          }}
        >
          Refresh
        </button>
      </div>
      {loading ? (
        <p role="status">Loading {config.title.toLowerCase()}…</p>
      ) : error ? (
        <ErrorBlock error={error} retry={refresh} />
      ) : (
        <>
          {result.data.length ? (
            <div
              className="admin-table-container"
              role="region"
              aria-label={config.title}
              tabIndex={0}
            >
              <table className="admin-table">
                <thead>
                  <tr>
                    {['ID', config.nameLabel, config.extraLabel, 'Actions'].map(
                      (h) => (
                        <th key={h} scope="col">
                          {h}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {result.data.map((row) => (
                    <tr key={row[config.id]}>
                      <td>#{row[config.id]}</td>
                      <td>
                        <strong>{row[config.name]}</strong>
                      </td>
                      <td>{row[config.extra] || '—'}</td>
                      <td>
                        <div className="ag-row-actions">
                          <button
                            type="button"
                            className="admin-secondary-button"
                            aria-label={`Edit ${row[config.name]}`}
                            onClick={() =>
                              setDialog({ mode: 'edit', record: row })
                            }
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="admin-secondary-button ag-danger"
                            aria-label={`Delete ${row[config.name]}`}
                            onClick={() =>
                              setDialog({ mode: 'delete', record: row })
                            }
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="admin-empty">
              <p>No {config.title.toLowerCase()} found.</p>
            </div>
          )}
          <PageControls
            page={page}
            metadata={result.pagination}
            name={config.title.toLowerCase()}
            setPage={setPage}
          />
        </>
      )}
      {dialog && (
        <ReferenceDialog
          kind={kind}
          {...dialog}
          onClose={() => setDialog(null)}
          onSaved={(message) => {
            setDialog(null);
            setNotice(message);
            refresh();
          }}
        />
      )}
    </section>
  );
}
