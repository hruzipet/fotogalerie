import { countPhotos, getDb } from "./db";

export interface GeocodedPlace {
  query: string;
  displayName: string;
  lat: number;
  lng: number;
  radiusDeg: number;
}

export async function geocodePlace(
  rawQuery: string
): Promise<GeocodedPlace | null> {
  const q = rawQuery.trim().toLowerCase();
  if (q.length < 2) return null;

  const db = getDb();
  const cached = db
    .prepare("SELECT * FROM geocode_cache WHERE query = ?")
    .get(q) as
    | {
        query: string;
        display_name: string;
        lat: number;
        lng: number;
        radius_deg: number;
      }
    | undefined;

  if (cached) {
    if (!cached.display_name) return null;
    // Re-check if cached location had 0 photos? Only use cache if valid
    const cachedCount = countPhotos({
      lat: Number(cached.lat),
      lng: Number(cached.lng),
      radiusDeg: Number(cached.radius_deg),
    });
    if (cachedCount > 0) {
      return {
        query: cached.query,
        displayName: cached.display_name,
        lat: Number(cached.lat),
        lng: Number(cached.lng),
        radiusDeg: Number(cached.radius_deg),
      };
    }
  }

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&accept-language=cs&q=${encodeURIComponent(
      rawQuery.trim()
    )}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "RodinnaFotogalerie/1.0 (self-hosted)",
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      display_name?: string;
      lat?: string;
      lon?: string;
      boundingbox?: [string, string, string, string];
    }[];

    if (!Array.isArray(data) || data.length === 0) {
      db.prepare(
        "INSERT OR REPLACE INTO geocode_cache (query, display_name, lat, lng, radius_deg, created_at) VALUES (?, '', 0, 0, 0, ?)"
      ).run(q, new Date().toISOString());
      return null;
    }

    let bestPlace: GeocodedPlace | null = null;
    let bestCount = -1;

    for (const hit of data) {
      const lat = Number(hit.lat);
      const lng = Number(hit.lon);
      let radiusDeg = 0.04;
      if (hit.boundingbox && hit.boundingbox.length === 4) {
        const spanLat = Math.abs(
          Number(hit.boundingbox[1]) - Number(hit.boundingbox[0])
        );
        const spanLng = Math.abs(
          Number(hit.boundingbox[3]) - Number(hit.boundingbox[2])
        );
        radiusDeg = Math.min(
          0.25,
          Math.max(0.03, Math.max(spanLat, spanLng) * 0.75)
        );
      }

      const cnt = countPhotos({ lat, lng, radiusDeg });
      if (cnt > bestCount) {
        bestCount = cnt;
        bestPlace = {
          query: q,
          displayName: hit.display_name || rawQuery.trim(),
          lat,
          lng,
          radiusDeg,
        };
      }
    }

    if (!bestPlace) return null;

    db.prepare(
      "INSERT OR REPLACE INTO geocode_cache (query, display_name, lat, lng, radius_deg, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(
      q,
      bestPlace.displayName,
      bestPlace.lat,
      bestPlace.lng,
      bestPlace.radiusDeg,
      new Date().toISOString()
    );

    return bestPlace;
  } catch {
    return null;
  }
}
