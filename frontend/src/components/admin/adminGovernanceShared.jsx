import React, { useEffect, useState } from 'react';
import { getErrorMessage } from '../../api/client.js';
import { label } from './sessionDisplay.js';
import './adminGovernance.css';

export function usePagedRecords(read, key, page, setPage) {
  const [snapshot, setSnapshot] = useState({});
  const [revision, setRevision] = useState(0);
  const cacheKey = JSON.stringify([key, page, revision]);
  // Callers memoize read around their submitted filter values.
  useEffect(() => {
    const controller = new AbortController();
    Promise.resolve()
      .then(() => read({ page, limit: 20, signal: controller.signal }))
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(result?.data) || !result.pagination)
          throw new Error('Unexpected list response.');
        const last = Math.max(1, result.pagination.totalPages);
        if (page > last) {
          setPage(last);
          return;
        }
        setSnapshot({ cacheKey, result });
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          setSnapshot({
            cacheKey,
            error: getErrorMessage(err, 'Unable to load records.'),
          });
      });
    return () => controller.abort();
  }, [cacheKey, page, read, setPage]);
  const { result, error } = snapshot.cacheKey === cacheKey ? snapshot : {};
  return {
    result,
    error,
    loading: !result && !error,
    refresh: () => setRevision((n) => n + 1),
  };
}

export function PageControls({ page, metadata, setPage, name = 'records' }) {
  return (
    <nav className="admin-pagination" aria-label={name + ' pages'}>
      <span>
        {metadata.totalItems} {name}
      </span>
      <div className="admin-pagination-controls">
        <button
          type="button"
          className="admin-secondary-button"
          disabled={!metadata.hasPrevPage}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
        >
          Previous
        </button>
        <span>
          Page {page} of {Math.max(1, metadata.totalPages)}
        </span>
        <button
          type="button"
          className="admin-secondary-button"
          disabled={!metadata.hasNextPage}
          onClick={() => setPage((p) => p + 1)}
        >
          Next
        </button>
      </div>
    </nav>
  );
}
export function PageHeading({ title, description, children }) {
  return (
    <div className="admin-page-heading">
      <div>
        <p className="admin-breadcrumb">Administration / {title}</p>
        <h1>{title}</h1>
        <p className="admin-description">{description}</p>
      </div>
      {children}
    </div>
  );
}
export function Status({ value }) {
  return (
    <span className="admin-status" data-status={value}>
      {label(value)}
    </span>
  );
}
export function Field({ name, children, wide = false }) {
  return (
    <label className={'ag-field' + (wide ? ' ag-field-wide' : '')}>
      {name}
      {children}
    </label>
  );
}
export function SelectFilter({ name, value, values, onChange, all = 'All' }) {
  return (
    <Field name={name}>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{all}</option>
        {values.map((v) => (
          <option key={v} value={v}>
            {label(v)}
          </option>
        ))}
      </select>
    </Field>
  );
}
export function ErrorBlock({ error, retry }) {
  return (
    <div role="alert" className="admin-error">
      <p>{error}</p>
      {retry && (
        <button
          type="button"
          className="admin-secondary-button"
          onClick={retry}
        >
          Try again
        </button>
      )}
    </div>
  );
}
export function Facts({ fields }) {
  return (
    <dl className="ag-details">
      {Object.entries(fields).map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{value == null || value === '' ? '—' : value}</dd>
        </div>
      ))}
    </dl>
  );
}
