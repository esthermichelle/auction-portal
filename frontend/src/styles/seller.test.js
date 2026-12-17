import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const readStyle = (name) => readFileSync(resolve('src/styles', name), 'utf8');

describe('seller stylesheet boundaries', () => {
  it('scopes Seller modal labels and data-table rules to the dashboard', () => {
    const seller = readStyle('seller.css');
    expect(seller).toMatch(/\.seller-dashboard \.modal-card label\s*\{[^}]*display: flex;[^}]*margin-block: 12px;/);
    expect(seller).toMatch(/\.seller-dashboard \.data-table th\s*\{[^}]*color: #475364;[^}]*font-size: \.8rem;[^}]*font-weight: 500;/);
    expect(seller).toMatch(/\.seller-dashboard \.data-table td\s*\{[^}]*font-variant-numeric: tabular-nums;/);
    expect(seller).toMatch(/\.seller-dashboard \.data-table tbody tr:hover\s*\{[^}]*background: #f8f6f1;/);
    expect(seller).not.toMatch(/(?:^|,)\s*\.modal-card label\s*\{/m);
    expect(seller).not.toMatch(/^\.data-table (?:th|td|tbody tr:hover)\s*\{/m);
  });

  it('leaves Bidder and shared Admin Audit Logs styling in their own stylesheets', () => {
    const bidder = readStyle('bidder.css');
    const shared = readStyle('portal-pages.css');
    expect(bidder).toMatch(/\.data-table th\s*,\s*\.data-table td\s*\{/);
    expect(bidder).toMatch(/\.modal-card label\s*\{/);
    expect(shared).not.toMatch(/\.data-table/);
    expect(shared).not.toMatch(/\.modal-card label/);
  });
});
