// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { dataService, toError, type AppUser } from './dataService';

const sandboxUser: AppUser = {
  id: 'u-sandbox-1',
  displayName: 'Aman',
  isAnonymous: true,
  mode: 'sandbox',
};

beforeEach(() => {
  localStorage.clear();
});

describe('dataService utilities & sandbox routing', () => {
  it('normalizes unknown and Postgrest error shapes safely via toError', () => {
    expect(toError(new Error('boom')).message).toBe('boom');
    expect(toError({ message: 'RLS denied' }).message).toBe('RLS denied');
    expect(toError('string error').message).toBe('string error');
  });

  it('auto-geocodes origin and destination on sandbox trip creation', async () => {
    const { tripId } = await dataService.createTrip(sandboxUser, {
      name: 'Himachal Run',
      origin: 'Delhi',
      destination: 'Manali',
      startDate: '2026-12-10',
      endDate: '2026-12-15',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      displayName: 'Aman',
    });

    const bundle = await dataService.fetchTripBundle(sandboxUser, tripId);
    expect(bundle.stops).toHaveLength(2);
    expect(bundle.stops[0].place).toBe('Delhi');
    expect(bundle.stops[0].lat).toBeCloseTo(28.6139, 3);
    expect(bundle.stops[1].place).toBe('Manali');
    expect(bundle.stops[1].lat).toBeCloseTo(32.2432, 3);
  });
});
