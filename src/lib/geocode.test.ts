import { afterEach, describe, expect, it, vi } from 'vitest';
import { geocodePlaceOnce, geocodePlaceWithTimeout } from './geocode';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('geocodePlaceOnce', () => {
  it('returns null for empty input', async () => {
    expect(await geocodePlaceOnce('   ')).toBeNull();
  });

  it('resolves built-in hubs instantly and normalizes comma-separated regions', async () => {
    const delhi = await geocodePlaceOnce('New Delhi');
    expect(delhi).toEqual({ lat: 28.6139, lng: 77.209 });

    const jaipur = await geocodePlaceOnce('Jaipur, Rajasthan');
    expect(jaipur).toEqual({ lat: 26.9124, lng: 75.7873 });
  });

  it('deduplicates concurrent in-flight requests (React StrictMode safe)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({ results: [{ latitude: 26.2124, longitude: 78.1772 }] }),
        { status: 200 },
      ),
    );

    const [a, b] = await Promise.all([
      geocodePlaceOnce('Gwalior'),
      geocodePlaceOnce('Gwalior'),
    ]);

    expect(a).toEqual({ lat: 26.2124, lng: 78.1772 });
    expect(b).toEqual({ lat: 26.2124, lng: 78.1772 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('falls back cleanly from Open-Meteo -> Photon -> Nominatim and rejects out-of-range coordinates', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      // Open-Meteo returns invalid coordinate bounds -> ignored
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ results: [{ latitude: 999, longitude: 12 }] }), {
          status: 200,
        }),
      )
      // Photon empty
      .mockResolvedValueOnce(new Response(JSON.stringify({ features: [] }), { status: 200 }))
      // Nominatim valid hit
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ lat: '27.6094', lon: '75.1398' }]), { status: 200 }),
      );

    const res = await geocodePlaceOnce('Sikar Junction');
    expect(res).toEqual({ lat: 27.6094, lng: 75.1398 });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it('returns null within timeout when upstream geocoding hangs', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () => new Promise<Response>(() => {}),
    );

    const res = await geocodePlaceWithTimeout('UnreachableSlowTown', 30);
    expect(res).toBeNull();
  });
});
