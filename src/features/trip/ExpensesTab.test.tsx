// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExpensesTab } from './ExpensesTab';
import type { AppUser, TripBundle } from '../../lib/dataService';

const user: AppUser = {
  id: 'u-aman',
  displayName: 'Aman',
  isAnonymous: true,
  mode: 'sandbox',
};

function buildBundle(): TripBundle {
  const now = new Date().toISOString();
  const futureJoin = new Date(Date.now() + 86400_000).toISOString();
  return {
    trip: {
      id: 'trip-1',
      name: 'Rajasthan Road Trip',
      origin: 'Jaipur',
      destination: 'Udaipur',
      startDate: '2026-12-01',
      endDate: '2026-12-05',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      joinCode: 'DM1234',
      status: 'active',
      budgetMinor: 2000000,
      isDemo: false,
      createdBy: 'u-aman',
      createdAt: now,
      closedAt: null,
    },
    members: [
      {
        id: 'm-aman',
        tripId: 'trip-1',
        userId: 'u-aman',
        displayName: 'Aman',
        role: 'admin',
        upiId: null,
        joinedAt: now,
        eligibleFrom: null,
        leftAt: null,
        isActive: true,
      },
      {
        id: 'm-riya',
        tripId: 'trip-1',
        userId: 'u-riya',
        displayName: 'Riya',
        role: 'member',
        upiId: null,
        joinedAt: now,
        eligibleFrom: null,
        leftAt: null,
        isActive: true,
      },
      {
        id: 'm-late',
        tripId: 'trip-1',
        userId: 'u-late',
        displayName: 'Neha (Later)',
        role: 'member',
        upiId: null,
        joinedAt: futureJoin,
        eligibleFrom: futureJoin,
        leftAt: null,
        isActive: true,
      },
    ],
    invites: [],
    stops: [],
    legs: [],
    expenses: [
      {
        id: 'exp-1',
        tripId: 'trip-1',
        clientId: 'c-exp-1',
        title: 'Chokhi Dhani Group Dinner',
        amountMinor: 200000,
        category: 'food',
        occurredAt: now,
        payerId: 'm-riya',
        splitType: 'equal',
        isFixedCost: false,
        notes: null,
        receiptPath: null,
        status: 'active',
        needsReview: false,
        version: 1,
        createdByMemberId: 'm-riya',
        createdAt: now,
        updatedAt: now,
        shares: [
          { id: 'sh-1', expenseId: 'exp-1', memberId: 'm-aman', amountMinor: 100000, adminOverride: false },
          { id: 'sh-2', expenseId: 'exp-1', memberId: 'm-riya', amountMinor: 100000, adminOverride: false },
        ],
      },
    ],
    changeRequests: [],
    payments: [],
    comments: [],
    auditLog: [],
    attachments: [],
    polls: [],
    rallyPins: [],
    liveLocations: [],
    myMemberId: 'm-aman',
  };
}

afterEach(() => {
  cleanup();
});

describe('ExpensesTab', () => {
  it('renders Deletion Protection, KPI totals, and unanimous delete lock modal', () => {
    render(
      <ExpensesTab
        user={user}
        bundle={buildBundle()}
        offlineQueue={[]}
        onRefresh={vi.fn()}
        onQueueChanged={vi.fn()}
      />,
    );

    expect(screen.getByText(/Deletion Protection:/i)).toBeInTheDocument();
    expect(screen.getByText('Chokhi Dhani Group Dinner')).toBeInTheDocument();
    expect(screen.getAllByText('₹2,000').length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole('button', { name: /^remove$/i }));

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Unanimous Member Acceptance Required');
    expect(dialog).toHaveTextContent('all 2 involved members');
    expect(screen.getByRole('button', { name: /send delete request/i })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('excludes late joiners by default in Quick Add and validates exact split mismatches', () => {
    render(
      <ExpensesTab
        user={user}
        bundle={buildBundle()}
        offlineQueue={[]}
        onRefresh={vi.fn()}
        onQueueChanged={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /add expense/i }));

    fireEvent.change(screen.getByLabelText(/Amount \(INR\)/i), { target: { value: '500' } });
    expect(screen.getByText(/Split among \(2 of 3 members charged\)/i)).toBeInTheDocument();
    expect(screen.getByText('Joined later (Admin can include)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /exact amounts/i }));

    expect(screen.getByText(/Remaining to allocate:/i)).toBeInTheDocument();
  });
});
