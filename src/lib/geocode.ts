const geocodeCache = new Map<string, { lat: number; lng: number }>();
const inFlightRequests = new Map<string, Promise<{ lat: number; lng: number } | null>>();

const KNOWN_PLACES: Record<string, { lat: number; lng: number }> = {
  delhi: { lat: 28.6139, lng: 77.209 },
  'new delhi': { lat: 28.6139, lng: 77.209 },
  ncr: { lat: 28.6139, lng: 77.209 },
  noida: { lat: 28.5355, lng: 77.391 },
  gurgaon: { lat: 28.4595, lng: 77.0266 },
  gurugram: { lat: 28.4595, lng: 77.0266 },
  ghaziabad: { lat: 28.6692, lng: 77.4538 },
  faridabad: { lat: 28.4089, lng: 77.3178 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  bombay: { lat: 19.076, lng: 72.8777 },
  goa: { lat: 15.2993, lng: 74.124 },
  panaji: { lat: 15.4909, lng: 73.8278 },
  jaipur: { lat: 26.9124, lng: 75.7873 },
  udaipur: { lat: 24.5854, lng: 73.7125 },
  jodhpur: { lat: 26.2389, lng: 73.0243 },
  jaisalmer: { lat: 26.9157, lng: 70.9083 },
  pushkar: { lat: 26.4899, lng: 74.5511 },
  ajmer: { lat: 26.4499, lng: 74.6399 },
  bikaner: { lat: 28.0229, lng: 73.3119 },
  kota: { lat: 25.2138, lng: 75.8648 },
  'mount abu': { lat: 24.5926, lng: 72.7156 },
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  bangalore: { lat: 12.9716, lng: 77.5946 },
  mysore: { lat: 12.2958, lng: 76.6394 },
  mysuru: { lat: 12.2958, lng: 76.6394 },
  mangalore: { lat: 12.9141, lng: 74.856 },
  hampi: { lat: 15.335, lng: 76.46 },
  gokarna: { lat: 14.5479, lng: 74.3188 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  coimbatore: { lat: 11.0168, lng: 76.9558 },
  madurai: { lat: 9.9252, lng: 78.1198 },
  kanyakumari: { lat: 8.0883, lng: 77.5385 },
  kolkata: { lat: 22.5726, lng: 88.3639 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  visakhapatnam: { lat: 17.6868, lng: 83.2185 },
  vijayawada: { lat: 16.5062, lng: 80.648 },
  tirupati: { lat: 13.6288, lng: 79.4192 },
  pune: { lat: 18.5204, lng: 73.8567 },
  nagpur: { lat: 21.1458, lng: 79.0882 },
  nashik: { lat: 19.9975, lng: 73.7898 },
  aurangabad: { lat: 19.8762, lng: 75.3433 },
  ahmedabad: { lat: 23.0225, lng: 72.5714 },
  vadodara: { lat: 22.3072, lng: 73.1812 },
  surat: { lat: 21.1702, lng: 72.8311 },
  kochi: { lat: 9.9312, lng: 76.2673 },
  trivandrum: { lat: 8.5241, lng: 76.9366 },
  thiruvananthapuram: { lat: 8.5241, lng: 76.9366 },
  varanasi: { lat: 25.3176, lng: 82.9739 },
  lucknow: { lat: 26.8467, lng: 80.9462 },
  kanpur: { lat: 26.4499, lng: 80.3319 },
  prayagraj: { lat: 25.4358, lng: 81.8463 },
  ayodhya: { lat: 26.7922, lng: 82.1998 },
  agra: { lat: 27.1767, lng: 78.0081 },
  mathura: { lat: 27.4924, lng: 77.6737 },
  vrindavan: { lat: 27.5806, lng: 77.7006 },
  manali: { lat: 32.2432, lng: 77.1892 },
  shimla: { lat: 31.1048, lng: 77.1734 },
  dharamshala: { lat: 32.219, lng: 76.3234 },
  mcleodganj: { lat: 32.2426, lng: 76.3213 },
  dalhousie: { lat: 32.5387, lng: 75.971 },
  leh: { lat: 34.1526, lng: 77.5771 },
  ladakh: { lat: 34.1526, lng: 77.5771 },
  rishikesh: { lat: 30.0869, lng: 78.2676 },
  haridwar: { lat: 29.9457, lng: 78.1642 },
  kasol: { lat: 32.01, lng: 77.315 },
  spiti: { lat: 32.2461, lng: 78.0349 },
  darjeeling: { lat: 27.041, lng: 88.2663 },
  gangtok: { lat: 27.3314, lng: 88.6138 },
  ooty: { lat: 11.4102, lng: 76.695 },
  kodaikanal: { lat: 10.2381, lng: 77.4892 },
  munnar: { lat: 10.0889, lng: 77.0595 },
  coorg: { lat: 12.3375, lng: 75.8069 },
  pondicherry: { lat: 11.9416, lng: 79.8083 },
  puducherry: { lat: 11.9416, lng: 79.8083 },
  amritsar: { lat: 31.634, lng: 74.8723 },
  chandigarh: { lat: 30.7333, lng: 76.7794 },
  bhopal: { lat: 23.2599, lng: 77.4126 },
  indore: { lat: 22.7196, lng: 75.8577 },
  ujjain: { lat: 23.1765, lng: 75.7885 },
  patna: { lat: 25.5941, lng: 85.1376 },
  ranchi: { lat: 23.3441, lng: 85.3096 },
  bhubaneswar: { lat: 20.2961, lng: 85.8245 },
  puri: { lat: 19.8135, lng: 85.8312 },
  raipur: { lat: 21.2514, lng: 81.6296 },
  srinagar: { lat: 34.0837, lng: 74.7973 },
  jammu: { lat: 32.7266, lng: 74.857 },
  guwahati: { lat: 26.1445, lng: 91.7362 },
  shillong: { lat: 25.5788, lng: 91.8933 },
  lonavala: { lat: 18.7557, lng: 73.4091 },
  mahabaleshwar: { lat: 17.9307, lng: 73.6477 },
  alibaug: { lat: 18.6414, lng: 72.8722 },
  nainital: { lat: 29.3919, lng: 79.4542 },
  mussoorie: { lat: 30.4598, lng: 78.0644 },
  dehradun: { lat: 30.3165, lng: 78.0322 },
  london: { lat: 51.5072, lng: -0.1276 },
  paris: { lat: 48.8566, lng: 2.3522 },
  dubai: { lat: 25.2048, lng: 55.2708 },
  singapore: { lat: 1.3521, lng: 103.8198 },
  bangkok: { lat: 13.7563, lng: 100.5018 },
  phuket: { lat: 7.8804, lng: 98.3923 },
  tokyo: { lat: 35.6762, lng: 139.6503 },
  'new york': { lat: 40.7128, lng: -74.006 },
  bali: { lat: -8.3405, lng: 115.092 },
};

function isValidCoords(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

async function fetchOpenMeteo(query: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const res = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&language=en&format=json`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: Array<{ latitude: number; longitude: number }>;
    };
    const first = data.results?.[0];
    if (!first) return null;
    return isValidCoords(first.latitude, first.longitude)
      ? { lat: first.latitude, lng: first.longitude }
      : null;
  } catch {
    return null;
  }
}

async function fetchNominatim(query: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`,
      { headers: { Accept: 'application/json' } },
    );
    if (!res.ok) return null;
    const arr = (await res.json()) as Array<{ lat: string; lon: string }>;
    if (!arr.length) return null;
    const lat = Number.parseFloat(arr[0].lat);
    const lng = Number.parseFloat(arr[0].lon);
    return isValidCoords(lat, lng) ? { lat, lng } : null;
  } catch {
    return null;
  }
}

async function fetchPhoton(query: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const res = await fetch(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=1`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      features?: Array<{ geometry?: { coordinates?: [number, number] } }>;
    };
    const coords = data.features?.[0]?.geometry?.coordinates;
    if (!coords || coords.length < 2) return null;
    const [lng, lat] = coords;
    return isValidCoords(lat, lng) ? { lat, lng } : null;
  } catch {
    return null;
  }
}

async function lookupPlaceUncached(place: string): Promise<{ lat: number; lng: number } | null> {
  const cleaned = place.trim().slice(0, 120);
  if (!cleaned) return null;

  const lower = cleaned.toLowerCase();
  if (KNOWN_PLACES[lower]) return KNOWN_PLACES[lower];

  // Try normalized primary segment (e.g. "Jaipur, Rajasthan" -> "jaipur")
  const primarySegment = lower.split(',')[0]?.trim();
  if (primarySegment && KNOWN_PLACES[primarySegment]) {
    return KNOWN_PLACES[primarySegment];
  }

  // Open-Meteo is fast, CORS-friendly, and has generous rate limits
  const om =
    (await fetchOpenMeteo(cleaned)) ??
    (primarySegment && primarySegment !== lower ? await fetchOpenMeteo(primarySegment) : null);
  if (om) return om;

  // Fallback to Photon and OpenStreetMap Nominatim for landmarks / addresses
  const photon = await fetchPhoton(cleaned);
  if (photon) return photon;

  return fetchNominatim(cleaned);
}

/**
 * Resolves a place/city string into latitude and longitude with request deduplication
 * (safe under React StrictMode) and multi-provider geocoding fallback.
 */
export async function geocodePlaceOnce(
  place: string,
): Promise<{ lat: number; lng: number } | null> {
  const cleaned = place.trim().slice(0, 120);
  if (!cleaned) return null;

  const key = cleaned.toLowerCase();
  const cached = geocodeCache.get(key);
  if (cached) return cached;

  const existing = inFlightRequests.get(key);
  if (existing) return existing;

  const promise = lookupPlaceUncached(cleaned)
    .then((coords) => {
      if (coords) {
        geocodeCache.set(key, coords);
      }
      return coords;
    })
    .finally(() => {
      inFlightRequests.delete(key);
    });

  inFlightRequests.set(key, promise);
  return promise;
}

export async function geocodePlaceWithTimeout(
  place: string,
  timeoutMs = 1800,
): Promise<{ lat: number; lng: number } | null> {
  return Promise.race([
    geocodePlaceOnce(place),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]);
}
