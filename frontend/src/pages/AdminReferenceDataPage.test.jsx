import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminReferenceDataPage } from './AdminReferenceDataPage.jsx';

vi.mock('../api/admin.js', () => ({
  createGovernmentBody: vi.fn(),
  createStorageSite: vi.fn(),
  deleteGovernmentBody: vi.fn(),
  deleteStorageSite: vi.fn(),
  fetchGovernmentBodies: vi.fn(),
  fetchStorageSites: vi.fn(),
  updateGovernmentBody: vi.fn(),
  updateStorageSite: vi.fn(),
}));

import {
  createGovernmentBody,
  createStorageSite,
  deleteStorageSite,
  fetchGovernmentBodies,
  fetchStorageSites,
  updateGovernmentBody,
  updateStorageSite,
} from '../api/admin.js';

const page = { page: 1, limit: 20, totalItems: 25, totalPages: 2, hasNextPage: true, hasPrevPage: false };

beforeEach(() => {
  vi.clearAllMocks();
  fetchStorageSites.mockResolvedValue({ data: [{ yardId: '1', yardName: 'North yard', location: 'Cairo' }], pagination: page });
  fetchGovernmentBodies.mockResolvedValue({ data: [{ bodyId: '2', bodyName: 'Customs', contactInformation: 'Phone' }], pagination: page });
  createStorageSite.mockResolvedValue({});
  updateStorageSite.mockResolvedValue({});
  createGovernmentBody.mockResolvedValue({});
  updateGovernmentBody.mockResolvedValue({});
  deleteStorageSite.mockResolvedValue(undefined);
});

afterEach(() => vi.restoreAllMocks());

function renderPage() {
  return render(<MemoryRouter><AdminReferenceDataPage /></MemoryRouter>);
}

describe('AdminReferenceDataPage', () => {
  it('renders server pagination and loads the next page', async () => {
    renderPage();
    expect(await screen.findByText('North yard')).toBeTruthy();
    expect(screen.getByText(/25 total/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(fetchStorageSites).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, limit: 20 })));
  });

  it('creates and edits storage sites', async () => {
    renderPage();
    await screen.findByText('North yard');
    fireEvent.change(screen.getByLabelText('Yard name'), { target: { value: 'West yard' } });
    fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'Giza' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create record' }));
    await waitFor(() => expect(createStorageSite).toHaveBeenCalledWith({ yardName: 'West yard', location: 'Giza' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Yard name'), { target: { value: 'North yard revised' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updateStorageSite).toHaveBeenCalledWith('1', { yardName: 'North yard revised', location: 'Cairo' }));
  });

  it('clears government body contact to null on edit', async () => {
    renderPage();
    await screen.findByText('North yard');
    fireEvent.click(screen.getByRole('tab', { name: 'Government Bodies' }));
    await screen.findByText('Customs');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText(/Contact information/), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updateGovernmentBody).toHaveBeenCalledWith('2', { bodyName: 'Customs', contactInformation: '' }));
  });

  it('confirms deletion and displays referenced-record 409 errors', async () => {
    deleteStorageSite.mockRejectedValueOnce({ status: 409, message: 'Storage site cannot be deleted because it is referenced by existing items' });
    renderPage();
    await screen.findByText('North yard');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText(/referenced by existing items/)).toBeTruthy();
    expect(deleteStorageSite).toHaveBeenCalledWith('1');
  });
});
