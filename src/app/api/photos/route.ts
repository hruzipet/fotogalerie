import { NextRequest, NextResponse } from "next/server";
import { ensureDemoSeeded } from "@/lib/demo-seed";
import {
  countPhotos,
  getAvailableYears,
  getFolders,
  getGalleryStats,
  getGpsClusters,
  getMonthSummaries,
  queryPhotos,
} from "@/lib/db";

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

  const queryOpts = {
    folderId: sp.get("folderId") || undefined,
    albumId: sp.get("albumId") || undefined,
    favoritesOnly: sp.get("favorites") === "1",
    onThisDay: sp.get("onThisDay") === "1",
    hasGps,
    lat: latParam ? Number(latParam) : undefined,
    lng: lngParam ? Number(lngParam) : undefined,
    mediaType,
    year,
    month: sp.get("month") || undefined,
    sort,
    search: sp.get("q") || undefined,
    limit: sp.get("limit") ? Number(sp.get("limit")) : 60,
    offset: sp.get("offset") ? Number(sp.get("offset")) : 0,
  } as const;

  const photos = queryPhotos(queryOpts);
  const totalCount = countPhotos(queryOpts);
  const onThisDayPhotos = queryPhotos({ onThisDay: true, limit: 20 });
  const folders = getFolders();
  const stats = getGalleryStats();
  const years = getAvailableYears();
  const monthSummaries = year ? getMonthSummaries(year, mediaType) : [];
  const clusters = hasGps ? getGpsClusters() : [];

  return NextResponse.json({
    photos,
    totalCount,
    folders,
    stats,
    years,
    monthSummaries,
    clusters,
    onThisDayPhotos,
  });
}
