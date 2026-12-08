// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { sandboxApi } from './localSandbox';
import { calculateMemberLedgers } from './money';

// Minimal localStorage polyfill for Node test environment
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => {
    store.set(k, v);
  },
  removeItem: (k: string) => {
    store.delete(k);
  },
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};

describe('PRD End-to-End Checks (Sandbox API)', () => {
  beforeEach(() => {
    store.clear();
  });

  it('passes Demo Trip reference balances & late-joiner Neha exclusion', () => {
    const { tripId } = sandboxApi.seedDemoTrip('u-aman', 'Aman');
    const bundle = sandboxApi.fetchTripBundle(tripId, 'u-aman');
    const ledgers = calculateMemberLedgers(
      bundle.members,
      bundle.expenses,
      bundle.payments,
    );
    const byName = Object.fromEntries(
      bundle.members.map((m) => [
        m.displayName,
        ledgers.find((l) => l.memberId === m.id)!.balanceMinor,
      ]),
    );
    expect(byName['Aman']).toBe(490000);
    expect(byName['Riya']).toBe(-170000);
    expect(byName['Karan']).toBe(-290000);
    expect(byName['Neha (Day 4)']).toBe(-30000);
  });

  it('rejects stale concurrent stop edits with a conflict error', () => {
    const { tripId } = sandboxApi.createTrip('u-aman', {
      name: 'Concur Trip',
      origin: 'Jaipur',
      destination: 'Udaipur',
      startDate: '2026-12-07',
      endDate: '2026-12-10',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      displayName: 'Aman',
    });
    const b1 = sandboxApi.fetchTripBundle(tripId, 'u-aman');
    const stop = b1.stops[0];

    sandboxApi.saveStop(tripId, 'u-aman', {
      stopId: stop.id,
      place: 'Jaipur Pink City',
      expectedVersion: stop.version,
    });

    expect(() =>
      sandboxApi.saveStop(tripId, 'u-aman', {
        stopId: stop.id,
        place: 'Jaipur Old Town',
        expectedVersion: stop.version,
      }),
    ).toThrow(/Conflict/i);
  });

  it('prevents duplicate expenses on double-tap via clientId idempotency', () => {
    const { tripId } = sandboxApi.createTrip('u-aman', {
      name: 'Idemp Trip',
      origin: 'A',
      destination: 'B',
      startDate: '2026-12-07',
      endDate: '2026-12-10',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      displayName: 'Aman',
    });
    const b = sandboxApi.fetchTripBundle(tripId, 'u-aman');
    const amanId = b.myMemberId;
    const payload = {
      clientId: 'double-tap-123',
      title: 'Coffee',
      amountMinor: 15000,
      category: 'food' as const,
      occurredAt: '2026-12-07T10:00:00Z',
      payerId: amanId,
      splitType: 'equal' as const,
      isFixedCost: false,
      notes: null,
      receiptPath: null,
      shares: [{ memberId: amanId, amountMinor: 15000, adminOverride: false }],
    };

    const id1 = sandboxApi.addExpense(tripId, 'u-aman', payload);
    const id2 = sandboxApi.addExpense(tripId, 'u-aman', payload);
    expect(id1).toBe(id2);
    expect(sandboxApi.fetchTripBundle(tripId, 'u-aman').expenses).toHaveLength(1);
  });

  it('keeps balances unchanged on rejected payment and enforces payee-only confirm', () => {
    const start = new Date(Date.now() + 86400 * 1000).toISOString().slice(0, 10);
    const end = new Date(Date.now() + 4 * 86400 * 1000).toISOString().slice(0, 10);
    const { tripId, joinCode } = sandboxApi.createTrip('u-aman', {
      name: 'Pay Trip',
      origin: 'A',
      destination: 'B',
      startDate: start,
      endDate: end,
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      displayName: 'Aman',
    });
    sandboxApi.joinTripByCode('u-riya', joinCode, 'Riya');
    const b = sandboxApi.fetchTripBundle(tripId, 'u-aman');
    const amanId = b.members.find((m) => m.displayName === 'Aman')!.id;
    const riyaId = b.members.find((m) => m.displayName === 'Riya')!.id;

    sandboxApi.addExpense(tripId, 'u-aman', {
      clientId: 'e1',
      title: 'Cab',
      amountMinor: 20000,
      category: 'transport',
      occurredAt: new Date().toISOString(),
      payerId: amanId,
      splitType: 'equal',
      isFixedCost: false,
      notes: null,
      receiptPath: null,
      shares: [
        { memberId: amanId, amountMinor: 10000, adminOverride: false },
        { memberId: riyaId, amountMinor: 10000, adminOverride: false },
      ],
    });

    const payId = sandboxApi.createPayment(tripId, 'u-riya', {
      clientId: 'pay-1',
      fromMemberId: riyaId,
      toMemberId: amanId,
      amountMinor: 10000,
      method: 'upi',
      referenceNumber: 'UTR999',
    });

    // Riya cannot confirm her own payment to Aman
    expect(() =>
      sandboxApi.resolvePayment(tripId, 'u-riya', payId, 'confirmed'),
    ).toThrow(/Only the payee/);

    // Aman rejects it -> balance stays +10000
    sandboxApi.resolvePayment(tripId, 'u-aman', payId, 'rejected');
    const afterReject = sandboxApi.fetchTripBundle(tripId, 'u-aman');
    const ledgers = calculateMemberLedgers(
      afterReject.members,
      afterReject.expenses,
      afterReject.payments,
    );
    expect(ledgers.find((l) => l.memberId === amanId)?.balanceMinor).toBe(10000);
  });

  it('enforces vault access, single-apply poll, mutual live location, and erase on close', () => {
    const { tripId, joinCode } = sandboxApi.createTrip('u-aman', {
      name: 'Coord Trip',
      origin: 'Jaipur',
      destination: 'Udaipur',
      startDate: '2026-12-07',
      endDate: '2026-12-10',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      displayName: 'Aman',
    });
    sandboxApi.joinTripByCode('u-riya', joinCode, 'Riya');
    const b = sandboxApi.fetchTripBundle(tripId, 'u-aman');
    const amanId = b.myMemberId;

    // 1. Vault access restriction (Riya cannot access Aman-only file)
    const raw = JSON.parse(localStorage.getItem('tripsplit-sandbox-db-v1')!);
    raw.attachments.push({
      id: 'att-secret',
      tripId,
      stopId: null,
      legId: null,
      title: 'Private Flight',
      kind: 'file',
      textContent: null,
      storagePath: `${tripId}/secret.pdf`,
      mimeType: 'application/pdf',
      sizeBytes: 100,
      uploadedByMemberId: amanId,
      allowedMemberIds: [amanId],
      createdAt: new Date().toISOString(),
    });
    raw.fileBlobs[`${tripId}/secret.pdf`] = {
      dataUrl: 'data:application/pdf;base64,AA==',
      mimeType: 'application/pdf',
      name: 'secret.pdf',
    };
    localStorage.setItem('tripsplit-sandbox-db-v1', JSON.stringify(raw));

    expect(() =>
      sandboxApi.getVaultFileUrl(tripId, 'u-riya', `${tripId}/secret.pdf`),
    ).toThrow(/Access denied/);

    // 2. Poll winner can only be applied once
    sandboxApi.createPoll(tripId, 'u-aman', {
      question: 'Add Ajmer?',
      closesAt: new Date(Date.now() + 3600_000).toISOString(),
      options: [
        {
          label: 'Add Ajmer',
          actionType: 'add_stop',
          actionPayload: { after_stop_id: b.stops[0].id, place: 'Ajmer' },
        },
        { label: 'No', actionType: 'none', actionPayload: null },
      ],
    });
    const bPoll = sandboxApi.fetchTripBundle(tripId, 'u-aman');
    const poll = bPoll.polls[0];
    sandboxApi.votePoll(tripId, 'u-aman', poll.id, poll.options[0].id);
    sandboxApi.votePoll(tripId, 'u-riya', poll.id, poll.options[0].id);
    sandboxApi.applyPollWinner(tripId, 'u-aman', poll.id);
    expect(sandboxApi.fetchTripBundle(tripId, 'u-aman').stops).toHaveLength(3);
    expect(() =>
      sandboxApi.applyPollWinner(tripId, 'u-aman', poll.id),
    ).toThrow(/already been applied/);

    // 3. Mutual live location & erase on trip close
    sandboxApi.shareLiveLocation(tripId, 'u-aman', 26.9, 75.7, 10);
    // Riya is NOT sharing -> sees 0 locations
    expect(sandboxApi.fetchTripBundle(tripId, 'u-riya').liveLocations).toHaveLength(0);
    // Riya shares -> sees both
    sandboxApi.shareLiveLocation(tripId, 'u-riya', 26.91, 75.71, 10);
    expect(sandboxApi.fetchTripBundle(tripId, 'u-riya').liveLocations).toHaveLength(2);

    // Close trip -> erases all positions; reopen does not bring them back
    sandboxApi.closeTrip(tripId, 'u-aman');
    sandboxApi.reopenTrip(tripId, 'u-aman');
    expect(sandboxApi.fetchTripBundle(tripId, 'u-aman').liveLocations).toHaveLength(0);
  });

  it('supports email sign-up/sign-in and adding/inviting members by email', () => {
    const aman = sandboxApi.signUpEmail('aman@test.com', 'secret123', 'Aman');
    const riya = sandboxApi.signUpEmail('riya@test.com', 'secret123', 'Riya');
    const { tripId } = sandboxApi.createTrip(aman.id, {
      name: 'Email Trip',
      origin: 'Delhi',
      destination: 'Manali',
      startDate: '2026-12-07',
      endDate: '2026-12-10',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      displayName: 'Aman',
    });

    // Registered user Riya is added directly and visible to Aman
    const addRes = sandboxApi.inviteMemberByEmail(tripId, aman.id, 'riya@test.com');
    expect(addRes.status).toBe('added');
    expect(sandboxApi.fetchTripBundle(tripId, aman.id).members).toHaveLength(2);
    expect(sandboxApi.listMyTrips(riya.id)).toHaveLength(1);

    // Unregistered user Neha gets a visible pending invite, then auto-joins on sign-up
    const invRes = sandboxApi.inviteMemberByEmail(tripId, aman.id, 'neha@test.com');
    expect(invRes.status).toBe('invited');
    expect(sandboxApi.fetchTripBundle(tripId, aman.id).invites).toHaveLength(1);

    const neha = sandboxApi.signUpEmail('neha@test.com', 'secret123', 'Neha');
    expect(sandboxApi.listMyTrips(neha.id)).toHaveLength(1);
    const bAfter = sandboxApi.fetchTripBundle(tripId, aman.id);
    expect(bAfter.invites).toHaveLength(0);
    expect(bAfter.members.some((m) => m.email === 'neha@test.com')).toBe(true);
  });

  it('prevents deleting another member or shared expense until ALL involved members accept', () => {
    const start = new Date(Date.now() + 86400 * 1000).toISOString().slice(0, 10);
    const end = new Date(Date.now() + 4 * 86400 * 1000).toISOString().slice(0, 10);
    const { tripId, joinCode } = sandboxApi.createTrip('u-aman', {
      name: 'Protected Delete Trip',
      origin: 'A',
      destination: 'B',
      startDate: start,
      endDate: end,
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      displayName: 'Aman',
    });
    sandboxApi.joinTripByCode('u-riya', joinCode, 'Riya');
    sandboxApi.joinTripByCode('u-karan', joinCode, 'Karan');
    const b = sandboxApi.fetchTripBundle(tripId, 'u-aman');
    const amanId = b.members.find((m) => m.displayName === 'Aman')!.id;
    const riyaId = b.members.find((m) => m.displayName === 'Riya')!.id;
    const karanId = b.members.find((m) => m.displayName === 'Karan')!.id;

    const expId = sandboxApi.addExpense(tripId, 'u-aman', {
      clientId: 'prot-1',
      title: 'Hotel Booking',
      amountMinor: 30000,
      category: 'stay',
      occurredAt: new Date().toISOString(),
      payerId: amanId,
      splitType: 'equal',
      isFixedCost: true,
      notes: null,
      receiptPath: null,
      shares: [
        { memberId: amanId, amountMinor: 10000, adminOverride: false },
        { memberId: riyaId, amountMinor: 10000, adminOverride: false },
        { memberId: karanId, amountMinor: 10000, adminOverride: false },
      ],
    });

    // Riya requests deletion -> cannot delete immediately
    const req1 = sandboxApi.requestExpenseChange(tripId, 'u-riya', {
      expenseId: expId,
      requestType: 'void',
      reason: 'Mistaken entry',
      proposedPayload: {
        amountMinor: 30000,
        occurredAt: new Date().toISOString(),
        payerId: amanId,
        splitType: 'equal',
        shares: [
          { memberId: amanId, amountMinor: 10000 },
          { memberId: riyaId, amountMinor: 10000 },
          { memberId: karanId, amountMinor: 10000 },
        ],
      },
      expectedVersion: 1,
    });
    expect(req1.appliedImmediately).toBe(false);

    const crId = sandboxApi.fetchTripBundle(tripId, 'u-aman').changeRequests[0].id;
    // Aman accepts, but Karan hasn't accepted yet -> expense stays active
    expect(sandboxApi.voteChangeRequest(tripId, 'u-aman', crId, 'approve')).toBe('pending');
    expect(sandboxApi.fetchTripBundle(tripId, 'u-aman').expenses[0].status).toBe('active');

    // Karan accepts -> unanimous (3/3) -> now expense is voided
    expect(sandboxApi.voteChangeRequest(tripId, 'u-karan', crId, 'approve')).toBe('approved');
    expect(sandboxApi.fetchTripBundle(tripId, 'u-aman').expenses[0].status).toBe('void');
  });
});
