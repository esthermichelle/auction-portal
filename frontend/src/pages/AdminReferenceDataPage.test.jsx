// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react';
import * as api from '../api/adminReference.js';
import AdminReferenceDataPage from './AdminReferenceDataPage.jsx';
vi.mock('../api/adminReference.js', () => ({
  fetchReferenceRecords: vi.fn(),
  fetchReferenceRecord: vi.fn(),
  createReferenceRecord: vi.fn(),
  updateReferenceRecord: vi.fn(),
  deleteReferenceRecord: vi.fn(),
}));
const site = { yardId: '3', yardName: 'Cairo yard', location: 'Cairo' };
const body = {
  bodyId: '4',
  bodyName: 'Transport Authority',
  contactInformation: 'Office 2',
};
const pagination = {
  totalItems: 1,
  totalPages: 1,
  hasPrevPage: false,
  hasNextPage: false,
};
afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  api.fetchReferenceRecords.mockImplementation((kind) =>
    Promise.resolve({ data: [kind === 'sites' ? site : body], pagination }),
  );
  api.fetchReferenceRecord.mockImplementation((kind) =>
    Promise.resolve(kind === 'sites' ? site : body),
  );
});
it('switches reference record types', async () => {
  render(<AdminReferenceDataPage />);
  await screen.findByText('Cairo yard');
  fireEvent.click(screen.getByText('Government bodies'));
  await screen.findByText('Transport Authority');
  expect(api.fetchReferenceRecords).toHaveBeenLastCalledWith(
    'bodies',
    expect.objectContaining({ page: 1 }),
  );
});
it('creates a storage site', async () => {
  api.createReferenceRecord.mockResolvedValue({});
  render(<AdminReferenceDataPage />);
  fireEvent.click(screen.getByText('Add storage site'));
  const d = within(screen.getByRole('dialog'));
  fireEvent.change(d.getByLabelText('Yard name'), {
    target: { value: ' Giza yard ' },
  });
  fireEvent.change(d.getByLabelText('Location'), { target: { value: 'Giza' } });
  fireEvent.click(d.getByText('Save'));
  await screen.findByText('Yard name created.');
  expect(api.createReferenceRecord).toHaveBeenCalledWith('sites', {
    yardName: 'Giza yard',
    location: 'Giza',
  });
});
it('allows clearing nullable body contact information', async () => {
  api.updateReferenceRecord.mockResolvedValue({});
  render(<AdminReferenceDataPage />);
  fireEvent.click(screen.getByText('Government bodies'));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Edit Transport Authority' }),
  );
  const d = within(screen.getByRole('dialog'));
  fireEvent.change(await d.findByLabelText('Contact information (optional)'), {
    target: { value: '' },
  });
  fireEvent.click(d.getByText('Save'));
  await screen.findByText('Body name updated.');
  expect(api.updateReferenceRecord).toHaveBeenCalledWith('bodies', '4', {
    bodyName: 'Transport Authority',
    contactInformation: null,
  });
});
it('requires deletion confirmation', async () => {
  render(<AdminReferenceDataPage />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Delete Cairo yard' }),
  );
  const d = within(screen.getByRole('dialog'));
  await d.findByText('Confirm deletion');
  expect(api.deleteReferenceRecord).not.toHaveBeenCalled();
  fireEvent.click(d.getByText('Cancel'));
  expect(api.deleteReferenceRecord).not.toHaveBeenCalled();
});
it('shows conflict if a reference is in use', async () => {
  api.deleteReferenceRecord.mockRejectedValue({
    status: 409,
    message: 'Referenced',
  });
  render(<AdminReferenceDataPage />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Delete Cairo yard' }),
  );
  const d = within(screen.getByRole('dialog'));
  fireEvent.click(await d.findByText('Confirm deletion'));
  await screen.findByText(/cannot be deleted while other records reference/);
  expect(d.queryByText('Confirm deletion')).toBeNull();
});
