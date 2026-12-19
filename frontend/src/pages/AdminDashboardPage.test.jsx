// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { AdminDashboardPage } from "./AdminDashboardPage.jsx";
import { resetAdminMock } from "../api/adminMock.js";
import { MemoryRouter } from 'react-router-dom';

beforeEach(() => {
  vi.stubEnv("VITE_ADMIN_MOCK", "true");
  resetAdminMock();
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("AdminDashboardPage", () => {
  it('links to users, sessions, and reference data workspaces', async () => {
    render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>);
    expect(await screen.findByRole('link', { name: 'Users' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sessions' }).getAttribute('href')).toBe('/admin/sessions');
    expect(screen.getByRole('link', { name: 'Reference Data' }).getAttribute('href')).toBe('/admin/reference-data');
  });
  it("requires confirmation before closing a live auction session", async () => {
    render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>);
    const closeButtons = await screen.findAllByRole("button", {
      name: "Close session",
    });
    fireEvent.click(closeButtons[0]);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Close session #101\?/)).toBeTruthy();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Close session" }),
    );

    expect(
      await screen.findByText(/Session #101 closed successfully\./),
    ).toBeTruthy();
  });

  it("approves escalated wins only after confirmation", async () => {
    render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("tab", { name: "Escalated Approvals" }));
    const approveButtons = await screen.findAllByRole("button", {
      name: /Approve win on behalf of seller/,
    });
    fireEvent.click(approveButtons[0]);

    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Approve win" }),
    );
    expect(
      await screen.findByText(
        /Listing #401 win approved on behalf of seller\./,
      ),
    ).toBeTruthy();
  });

  it("processes defaults and reports nothing on repeat execution", async () => {
    render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("tab", { name: "Overdue Defaults" }));
    await screen.findByText(/2019 Nissan Sunny Fleet Lot/);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      fireEvent.click(screen.getByRole("button", { name: "Process Defaults" }));
      const dialog = await screen.findByRole("dialog");
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Process Defaults" }),
      );

      if (attempt === 0) {
        expect(
          await screen.findByText(/Process Defaults complete — 2 processed/),
        ).toBeTruthy();
      } else {
        await waitFor(() => {
          expect(screen.getByText("Nothing to process")).toBeTruthy();
        });
      }
    }
  });

  it("requires a reason before rejecting bidder verification", async () => {
    render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("tab", { name: "Users & Verification" }));
    const rejectButtons = await screen.findAllByRole("button", {
      name: "Reject verification",
    });
    fireEvent.click(rejectButtons[0]);

    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Reject verification" }),
    );
    expect(within(dialog).getByText("Reason is required.")).toBeTruthy();

    fireEvent.change(within(dialog).getByRole("textbox"), {
      target: { value: "Blurry national ID scan" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Reject verification" }),
    );
    expect(
      await screen.findByText(/verification updated to REJECTED/),
    ).toBeTruthy();
  });

  it("filters audit logs by action type", async () => {
    render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("tab", { name: "Audit Logs" }));

    const auditTable = await screen.findByRole("table");
    expect(within(auditTable).getByText("OPEN_SESSION")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Action type"), {
      target: { value: "SUSPEND_SESSION" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));

    await waitFor(() => {
      expect(
        within(screen.getByRole("table")).queryByText("OPEN_SESSION"),
      ).toBeNull();
    });
    expect(
      within(screen.getByRole("table")).getByText("SUSPEND_SESSION"),
    ).toBeTruthy();
  });
});

it('uses managed sessions and seller names in real mode without mock-only actions', async () => {
  vi.stubEnv('VITE_ADMIN_MOCK','false');
  const fetcher = vi.fn(async url => ({
    ok:true, status:200, json:async () => ({data:url.startsWith('/api/users') ?
      [{userId:'8',username:'seller8'}] : [
      {sessionId:'9', sellerId:'8',sessionStatus:'CLOSED', listings:[{listingStatus:'DEFAULTED',lotId:'26'}]},
      {sessionId:'10', sellerId:'8',sessionStatus:'LIVE',listings:[]}
    ]})
  }));
  vi.stubGlobal('fetch',fetcher);
  try {
    render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>);
    await screen.findAllByText('seller8');
    fireEvent.click(screen.getByRole('button',{name:/Defaulted listings/}));
    expect(screen.getByRole('link',{name:'Manage session'}).getAttribute('href')).toBe('/admin/sessions/9');
    expect(screen.getByText('Lot 26')).toBeTruthy();
    expect(fetcher.mock.calls.every(([url]) => /^\/api\/(sessions\/manage|users)\?/.test(url))).toBe(true);
  } finally { vi.unstubAllGlobals(); }
});

it('reviews pending and recorded defaults separately using only the existing read APIs', async () => {
  vi.stubEnv('VITE_ADMIN_MOCK', 'false');
  const rows = [
    { lotId: 12, listingStatus: 'PAID' },
    { lotId: 13, listingStatus: 'AWAITING_FINAL_PAYMENT' },
    { lotId: 14, listingStatus: 'PENDING_APPROVAL', winDate: new Date().toISOString() },
    { lotId: 15, listingStatus: 'PENDING_APPROVAL', winDate: new Date(Date.now()-49*3600000).toISOString() },
    { lotId: 16, listingStatus: 'DEFAULTED' },
  ];
  const fetcher = vi.fn(async url => ({
    ok: true, status: 200, json: async () => ({ data: url.startsWith('/api/users') ? [] :
      [{ sessionId: '7', sellerId: '9', sessionStatus: 'CLOSED', listings: rows }] })
  }));
  vi.stubGlobal('fetch', fetcher);
  try {
    render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', {name:'Escalated Approvals'}));
    await screen.findByText('Lot 15');
    expect(screen.queryByText(/Pending winner approvals|All winners awaiting/)).toBeNull();
    expect(screen.getAllByText(/^Lot /).map(n => n.textContent)).toEqual(['Lot 15','Lot 14']);
    expect(screen.getByText('Pending for 48+ hours')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name:'Overdue Defaults'}));
    expect(screen.queryByText(/Recorded defaults|These listings have already/)).toBeNull();
    expect(screen.getByText('Lot 16')).toBeTruthy();
    expect(screen.queryByText('Lot 13')).toBeNull();
    fireEvent.click(screen.getByRole('button', {name:'Sessions'}));
    expect(screen.getByText('Closed')).toBeTruthy();
    expect(fetcher.mock.calls.every(([url, opts]) =>
      /^\/api\/(sessions\/manage|users)\?/.test(url) && opts.method === 'GET')).toBe(true);
  } finally { vi.unstubAllGlobals(); }
});
