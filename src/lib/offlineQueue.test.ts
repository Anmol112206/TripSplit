import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueuedExpense } from './offlineQueue';

const store = new Map<string, QueuedExpense>();

vi.mock('idb', () => ({
  openDB: vi.fn(async () => ({
    put: async (_storeName: string, item: QueuedExpense) => {
      store.set(item.clientId, { ...item });
    },
    get: async (_storeName: string, key: string) => {
      const val = store.get(key);
      return val ? { ...val } : undefined;
    },
    getAll: async () => Array.from(store.values()),
    getAllFromIndex: async (_storeName: string, _idxName: string, tripId: string) =>
      Array.from(store.values()).filter((x) => x.tripId === tripId),
    delete: async (_storeName: string, key: string) => {
      store.delete(key);
    },
  })),
}));

import {
  enqueueOfflineExpense,
  listQueuedExpenses,
  markQueuedExpenseError,
  removeQueuedExpense,
} from './offlineQueue';

const sampleItem = (clientId: string, tripId: string): QueuedExpense => ({
  clientId,
  tripId,
  title: 'Highway Chai',
  amountMinor: 15000,
  category: 'food',
  occurredAt: '2026-12-08T08:00:00Z',
  payerId: 'm1',
  splitType: 'equal',
  isFixedCost: false,
  notes: null,
  shares: [{ memberId: 'm1', amountMinor: 15000, adminOverride: false }],
  queuedAt: '2026-12-08T08:00:01Z',
  lastError: null,
});

beforeEach(() => {
  store.clear();
});

describe('offlineQueue IndexedDB store', () => {
  it('enqueues, filters by tripId, records sync errors, and removes synced items', async () => {
    await enqueueOfflineExpense(sampleItem('c1', 'trip-a'));
    await enqueueOfflineExpense(sampleItem('c2', 'trip-b'));

    const tripAItems = await listQueuedExpenses('trip-a');
    expect(tripAItems).toHaveLength(1);
    expect(tripAItems[0].clientId).toBe('c1');

    const allItems = await listQueuedExpenses();
    expect(allItems).toHaveLength(2);

    await markQueuedExpenseError('c1', 'Network unreachable');
    const updated = await listQueuedExpenses('trip-a');
    expect(updated[0].lastError).toBe('Network unreachable');

    await removeQueuedExpense('c1');
    expect(await listQueuedExpenses('trip-a')).toHaveLength(0);
    expect(await listQueuedExpenses()).toHaveLength(1);
  });
});
