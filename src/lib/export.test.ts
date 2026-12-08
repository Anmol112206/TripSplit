import { describe, expect, it } from 'vitest';
import {
  buildTripCsv,
  buildWhatsAppRallyUrl,
  buildWhatsAppReminderUrl,
  csvEscape,
} from './export';
import type { Expense, Member, Payment, Trip } from '../types/domain';

describe('csvEscape & formula injection defense', () => {
  it('escapes formula triggers while preserving valid negative decimal balances', () => {
    expect(csvEscape('=CMD|"calc"!A0')).toBe("'=CMD|\"\"calc\"\"!A0".replace(/^/, '"').concat('"'));
    expect(csvEscape('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(csvEscape('+1+1')).toBe("'+1+1");
    expect(csvEscape('@user')).toBe("'@user");
    expect(csvEscape('-1+1')).toBe("'-1+1");
    expect(csvEscape('-250.50')).toBe('-250.50');
    expect(csvEscape('Hello, World')).toBe('"Hello, World"');
  });
});

describe('buildTripCsv & WhatsApp builders', () => {
  const trip: Trip = {
    id: 't1',
    name: 'Goa Escape',
    origin: 'Mumbai',
    destination: 'Goa',
    startDate: '2026-12-01',
    endDate: '2026-12-04',
    currency: 'INR',
    timezone: 'Asia/Kolkata',
    joinCode: 'GOA123',
    status: 'active',
    budgetMinor: 500000,
    isDemo: false,
    createdBy: 'u1',
    createdAt: '2026-11-30T10:00:00Z',
    closedAt: null,
  };

  const members: Member[] = [
    {
      id: 'm1',
      tripId: 't1',
      userId: 'u1',
      displayName: 'Aman',
      role: 'admin',
      upiId: 'am***@ok',
      joinedAt: '2026-11-30T10:00:00Z',
      eligibleFrom: null,
      leftAt: null,
      isActive: true,
    },
    {
      id: 'm2',
      tripId: 't1',
      userId: 'u2',
      displayName: 'Riya',
      role: 'member',
      upiId: null,
      joinedAt: '2026-11-30T10:00:00Z',
      eligibleFrom: null,
      leftAt: null,
      isActive: true,
    },
  ];

  const expenses: Expense[] = [
    {
      id: 'e1',
      tripId: 't1',
      clientId: 'c1',
      title: '=MaliciousTitle',
      amountMinor: 100000,
      category: 'food',
      occurredAt: '2026-12-01T14:00:00Z',
      payerId: 'm1',
      splitType: 'equal',
      isFixedCost: false,
      status: 'active',
      needsReview: false,
      version: 1,
      receiptPath: null,
      notes: null,
      createdByMemberId: 'm1',
      createdAt: '2026-12-01T14:00:00Z',
      updatedAt: '2026-12-01T14:00:00Z',
      shares: [
        { id: 's1', expenseId: 'e1', memberId: 'm1', amountMinor: 50000, adminOverride: false },
        { id: 's2', expenseId: 'e1', memberId: 'm2', amountMinor: 50000, adminOverride: false },
      ],
    },
  ];

  const payments: Payment[] = [];

  it('builds valid statement CSV with sanitized titles and correct net balances', () => {
    const csv = buildTripCsv(trip, members, expenses, payments);
    expect(csv).toContain("'=MaliciousTitle");
    expect(csv).toContain('Aman,admin,Active,1000.00,500.00,0.00,0.00,500.00');
    expect(csv).toContain('Riya,member,Active,0.00,500.00,0.00,0.00,-500.00');
    expect(csv).toContain('Riya,Aman,500.00');
  });

  it('encodes WhatsApp settlement and rally URLs safely', () => {
    const rem = buildWhatsAppReminderUrl({
      tripName: 'Goa Escape',
      debtorName: 'Riya',
      creditorName: 'Aman',
      amountMinor: 50000,
      currency: 'INR',
      tripUrl: 'https://grouptripsplit.vercel.app/trip/t1',
    });
    expect(rem.startsWith('https://wa.me/?text=')).toBe(true);
    expect(decodeURIComponent(rem)).toContain('Riya');
    expect(decodeURIComponent(rem)).toContain('Aman');

    const rally = buildWhatsAppRallyUrl({
      tripName: 'Goa Escape',
      place: 'Panaji Ferry Gate',
      meetAtIso: '2026-12-02T10:00:00Z',
      notes: 'Near main counter',
      tripUrl: 'https://grouptripsplit.vercel.app/trip/t1',
    });
    expect(decodeURIComponent(rally)).toContain('Panaji Ferry Gate');
  });
});
