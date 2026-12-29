import { NextRequest, NextResponse } from "next/server";
import { ensureDemoSeeded } from "@/lib/demo-seed";
import {
  countPhotos,
  getAvailableYears,
  getFolders,
  getGalleryStats,
  getGpsClusters,
  getMonthSummaries,
  getOnThisDayPhotos,
  iterateEmbeddings,
  queryPhotos,
  type PhotoQueryOptions,
} from "@/lib/db";
import { geocodePlace, type GeocodedPlace } from "@/lib/geocode";
import { freeText } from "@/lib/search";
import { semanticSearch } from "@/lib/semantic";

export async function GET(req: NextRequest) {
  ensureDemoSeeded();
  const sp = req.nextUrl.searchParams;

  const typeParam = sp.get("type");
  const mediaType =
    typeParam === "image" || typeParam === "video" ? typeParam : "all";
  const sortParam = sp.get("sort");
  const sort =
    sortParam === "oldest" || sortParam === "largest" ? sortParam : "newest";

  const latParam = sp.get("lat");
  const lngParam = sp.get("lng");
  const hasGps = sp.get("hasGps") === "1";
  const year = sp.get("year") || undefined;
  const startMonth = sp.get("startMonth") || undefined;
  if (startMonth && !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(startMonth)) {
    return NextResponse.json({ error: "Expected YYYY-MM" }, { status: 400 });
  }
  const search = sp.get("q") || undefined;
  const placeOnly = sp.get("place") === "1";
  if (search && (search.length > 200 || search.trim().split(/\s+/).length > 20)) {
    return NextResponse.json({ error: "Search is too long" }, { status: 400 });
  }

  let matchedPlace: GeocodedPlace | null = null;
  let lat = latParam ? Number(latParam) : undefined;
  let lng = lngParam ? Number(lngParam) : undefined;
  let radiusDeg: number | undefined;

  if (placeOnly && search && search.trim()) {
    matchedPlace = await geocodePlace(search);
    if (matchedPlace) {
      lat = matchedPlace.lat;
      lng = matchedPlace.lng;
      radiusDeg = matchedPlace.radiusDeg;
    }
  }

  // Names and tags are exact; image content is searched only when they find nothing.
  const text = !placeOnly && search ? freeText(search) : undefined;
  const contentIds = text && countPhotos({ search: text }) === 0
    ? await semanticSearch(text, iterateEmbeddings)
    : undefined;

  const queryOpts: PhotoQueryOptions = {
    contentIds,
    folderId: sp.get("folderId") || undefined,
    albumId: sp.get("albumId") || undefined,
    favoritesOnly: sp.get("favorites") === "1",
    onThisDay: sp.get("onThisDay") === "1",
    hasGps,
    lat,
    lng,
    radiusDeg,
    mediaType,
    year,
    startMonth,
    month: sp.get("month") || undefined,
    sort,
    search: placeOnly ? undefined : search,
    limit: sp.get("limit") ? Number(sp.get("limit")) : 60,
    offset: sp.get("offset") ? Number(sp.get("offset")) : 0,
  };

  const photos = placeOnly && !matchedPlace ? [] : queryPhotos(queryOpts);
  const totalCount = placeOnly && !matchedPlace ? 0 : countPhotos(queryOpts);

  const includeMeta = sp.get("meta") !== "0";
  const includeFolders = sp.get("folders") === "1" || includeMeta;

  const onThisDayPhotos = includeMeta ? getOnThisDayPhotos(2, 30) : undefined;
  const folders = includeFolders
    ? getFolders({
        year,
        month: sp.get("month") || undefined,
        mediaType,
        search: placeOnly ? undefined : search,
        contentIds,
      })
    : undefined;
  const stats = includeMeta ? getGalleryStats() : undefined;
  const years = includeMeta ? getAvailableYears() : undefined;
  const monthSummaries = year ? getMonthSummaries(year, mediaType) : [];
  const clusters = hasGps ? getGpsClusters() : [];

  return NextResponse.json({
    photos,
    totalCount,
    matchedPlace,
    ...(folders !== undefined ? { folders } : {}),
    ...(stats !== undefined ? { stats } : {}),
    ...(years !== undefined ? { years } : {}),
    monthSummaries,
    clusters,
    ...(onThisDayPhotos !== undefined ? { onThisDayPhotos } : {}),
  });
}
