import { NextRequest, NextResponse } from "next/server";
import { getPhotoById } from "@/lib/db";
import { buildZipResponse } from "@/lib/media";
import type { Photo } from "@/lib/types";

export async function POST(req: NextRequest) {
  const body = (await req.json()) as { photoIds?: string[] };
  const ids = Array.isArray(body.photoIds) ? body.photoIds.slice(0, 100) : [];

  if (ids.length === 0) {
    return NextResponse.json(
      { error: "Vyber alespoň jednu fotku" },
      { status: 400 }
    );
  }

  const photos = ids
    .map((id) => getPhotoById(id))
    .filter((p): p is Photo => p !== null);

  return buildZipResponse(
    photos,
    `rodinne-fotky-${new Date().toISOString().slice(0, 10)}.zip`
  );
}
