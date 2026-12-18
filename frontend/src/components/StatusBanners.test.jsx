import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../context/AuthContext.jsx';
import { StatusBanners } from './StatusBanners.jsx';

describe('StatusBanners profile reasons', () => {
  it('renders cached account reasons without fetching during render', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const user = {
      userId: '3',
      userRole: 'BIDDER',
      accountStatus: 'DEFAULTED',
      verificationStatus: 'REJECTED',
      bidderType: 'INDIVIDUAL',
    };
    render(
      <AuthContext.Provider value={{
        user,
        isDefaulted: true,
        isDealerTaxCardExpired: false,
        extendedProfile: {
          userId: '3',
          data: { defaultReason: 'Exact default reason', rejectionReason: 'Exact rejection reason' },
          loading: false,
          error: '',
        },
      }}>
        <StatusBanners />
      </AuthContext.Provider>,
    );

    expect(screen.getByText(/Exact default reason/)).toBeTruthy();
    expect(screen.getByText(/Exact rejection reason/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
