// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppUser, TripBundle } from '../../lib/dataService';

vi.mock('leaflet', () => {
  const layerMock = () => ({
    bindTooltip: () => layerMock(),
    bindPopup: () => layerMock(),
    addTo: () => layerMock(),
  });
  return {
    default: {
      map: () => ({
        setView: () => {},
        fitBounds: () => {},
        invalidateSize: () => {},
        remove: () => {},
      }),
      tileLayer: () => ({ addTo: () => {} }),
      circleMarker: layerMock,
      polyline: () => ({ addTo: () => {} }),
      latLngBounds: () => ({}),
    },
  };
});

import { dataService } from '../../lib/dataService';
import { RouteTab } from './RouteTab';

const user: AppUser = {
  id: 'u-aman',
  displayName: 'Aman',
  isAnonymous: true,
  mode: 'sandbox',
};

function buildRouteBundle(lat: number | null = null, lng: number | null = null): TripBundle {
  const now = new Date().toISOString();
  return {
    trip: {
      id: 'trip-route-1',
      name: 'Golden Triangle',
      origin: 'Delhi',
      destination: 'Jaipur',
      startDate: '2026-12-10',
      endDate: '2026-12-14',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      joinCode: 'RT1234',
      status: 'active',
      budgetMinor: null,
      isDemo: false,
      createdBy: 'u-aman',
      createdAt: now,
      closedAt: null,
    },
    members: [
      {
        id: 'm-aman',
        tripId: 'trip-route-1',
        userId: 'u-aman',
        displayName: 'Aman',
        role: 'admin',
        upiId: null,
        joinedAt: now,
        eligibleFrom: null,
        leftAt: null,
        isActive: true,
      },
    ],
    invites: [],
    stops: [
      {
        id: 'stop-1',
        tripId: 'trip-route-1',
        orderKey: 1000,
        place: 'Delhi',
        arrivalAt: null,
        departureAt: null,
        stayDuration: null,
        notes: null,
        lat,
        lng,
        version: 1,
        updatedAt: now,
      },
      {
        id: 'stop-2',
        tripId: 'trip-route-1',
        orderKey: 2000,
        place: 'Jaipur',
        arrivalAt: null,
        departureAt: null,
        stayDuration: null,
        notes: null,
        lat,
        lng,
        version: 1,
        updatedAt: now,
      },
    ],
    legs: [
      {
        id: 'leg-1',
        tripId: 'trip-route-1',
        fromStopId: 'stop-1',
        toStopId: 'stop-2',
        travelMode: 'car',
        notes: null,
        version: 1,
        updatedAt: now,
      },
    ],
    expenses: [],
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

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
});

describe('RouteTab', () => {
  it('auto-geocodes unpinned origin and destination stops and updates leg travel mode cleanly', async () => {
    const saveStopSpy = vi.spyOn(dataService, 'saveStop').mockResolvedValue('stop-1');
    const updateModeSpy = vi.spyOn(dataService, 'updateLegMode').mockResolvedValue(2);
    const onRefresh = vi.fn();

    render(
      <RouteTab
        user={user}
        bundle={buildRouteBundle(null, null)}
        onRefresh={onRefresh}
        onOpenAttachment={vi.fn()}
        onOpenVaultForTarget={vi.fn()}
      />,
    );

    expect(screen.getByText('Delhi')).toBeInTheDocument();
    expect(screen.getByText('Jaipur')).toBeInTheDocument();

    await waitFor(() => {
      expect(saveStopSpy).toHaveBeenCalledTimes(2);
    });

    expect(saveStopSpy).toHaveBeenNthCalledWith(
      1,
      user,
      'trip-route-1',
      expect.objectContaining({
        stopId: 'stop-1',
        place: 'Delhi',
        lat: 28.6139,
        lng: 77.209,
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Train' }));
    await waitFor(() => {
      expect(updateModeSpy).toHaveBeenCalledWith(user, 'trip-route-1', 'leg-1', 'train', 1);
    });
  });
});
