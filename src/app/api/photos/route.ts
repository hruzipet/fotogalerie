import { NextRequest, NextResponse } from "next/server";
import { ensureDemoSeeded } from "@/lib/demo-seed";
import { getFolders, getGalleryStats, queryPhotos } from "@/lib/db";

export async function GET(req: NextRequest) {
  ensureDemoSeeded();
  const sp = req.nextUrl.searchParams;

  const typeParam = sp.get("type");
  const mediaType =
    typeParam === "image" || typeParam === "video" ? typeParam : "all";

  const photos = queryPhotos({
    folderId: sp.get("folderId") || undefined,
    albumId: sp.get("albumId") || undefined,
    favoritesOnly: sp.get("favorites") === "1",
    onThisDay: sp.get("onThisDay") === "1",
    hasGps: sp.get("hasGps") === "1",
    mediaType,
    search: sp.get("q") || undefined,
    limit: sp.get("limit") ? Number(sp.get("limit")) : 1000,
    offset: sp.get("offset") ? Number(sp.get("offset")) : 0,
  });

  const onThisDayPhotos = queryPhotos({ onThisDay: true, limit: 20 });
  const folders = getFolders();
  const stats = getGalleryStats();

  return NextResponse.json({
    photos,
    folders,
    stats,
    onThisDayPhotos,
  });
}
