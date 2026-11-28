const geocodingEndpoint =
  process.env.DISTANCE_GEOCODING_URL || "https://nominatim.openstreetmap.org/search";
const routingEndpoint =
  process.env.DISTANCE_ROUTING_URL || "https://router.project-osrm.org/route/v1/driving";
const cacheDurationMs = 24 * 60 * 60 * 1000;
const maxCacheEntries = 500;
const geocodeCache = new Map();
const routeCache = new Map();
let geocodeQueue = Promise.resolve();
let lastGeocodeRequestAt = 0;

function getCached(cache, key) {
  const entry = cache.get(key);
  if (!entry || entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return undefined;
  }
  cache.delete(key);
  cache.set(key, entry);
  return entry.value;
}

function cacheValue(cache, key, value) {
  cache.delete(key);
  cache.set(key, { value, expiresAt: Date.now() + cacheDurationMs });
  if (cache.size > maxCacheEntries) cache.delete(cache.keys().next().value);
}

async function requestJson(url, options = {}) {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error("The distance service is unavailable. Please try again later.");
  }
  if (response.status === 429) {
    throw new Error("The distance service is busy. Please try again later.");
  }
  if (!response.ok) {
    throw new Error("The distance service could not calculate this route.");
  }
  try {
    return await response.json();
  } catch {
    throw new Error("The distance service returned an invalid response.");
  }
}

function geocode(city) {
  const key = city.trim().toLocaleLowerCase("en");
  const cached = getCached(geocodeCache, key);
  if (cached) return Promise.resolve(cached);

  const lookup = geocodeQueue.then(async () => {
    const queuedCache = getCached(geocodeCache, key);
    if (queuedCache) return queuedCache;

    const waitMs = Math.max(0, 1000 - (Date.now() - lastGeocodeRequestAt));
    if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
    lastGeocodeRequestAt = Date.now();

    const url = new URL(geocodingEndpoint);
    url.searchParams.set("q", city.trim());
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");
    url.searchParams.set("accept-language", "en");
    const results = await requestJson(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "TajTourTravels/1.0 (https://github.com/mrsaif7631/TajTourTravels)",
      },
    });
    const latitude = Number(results[0]?.lat);
    const longitude = Number(results[0]?.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      throw new Error(`Could not locate "${city}". Add the state or country to the city name and try again.`);
    }

    const result = { latitude, longitude };
    cacheValue(geocodeCache, key, result);
    return result;
  });
  geocodeQueue = lookup.catch(() => undefined);
  return lookup;
}

async function calculateRoadDistance(origin, destination) {
  const originKey = origin.trim().toLocaleLowerCase("en");
  const destinationKey = destination.trim().toLocaleLowerCase("en");
  const routeKey = `${originKey}\u0000${destinationKey}`;
  const cached = getCached(routeCache, routeKey);
  if (cached !== undefined) return cached;

  const [start, end] = await Promise.all([geocode(origin), geocode(destination)]);
  const endpoint = new URL(routingEndpoint);
  endpoint.pathname = `${endpoint.pathname.replace(/\/$/, "")}/${start.longitude},${start.latitude};${end.longitude},${end.latitude}`;
  endpoint.searchParams.set("overview", "false");
  endpoint.searchParams.set("alternatives", "false");
  endpoint.searchParams.set("steps", "false");

  const result = await requestJson(endpoint, {
    headers: { Accept: "application/json" },
  });
  const meters = Number(result.routes?.[0]?.distance);
  if (result.code !== "Ok" || !Number.isFinite(meters) || meters < 0 || meters > 20000000) {
    throw new Error("Could not find a drivable route between these cities. Check the city and state names.");
  }

  const distanceKm = Number((meters / 1000).toFixed(2));
  cacheValue(routeCache, routeKey, distanceKm);
  return distanceKm;
}

module.exports = { calculateRoadDistance };
