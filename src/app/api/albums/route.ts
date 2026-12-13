import { NextRequest, NextResponse } from "next/server";
import { addPhotosToAlbum, createAlbum, getAlbums } from "@/lib/db";
import { ensureDemoSeeded } from "@/lib/demo-seed";

export async function GET() {
  ensureDemoSeeded();
  return NextResponse.json({ albums: getAlbums() });
}

export async function POST(req: NextRequest) {
  const body = (await req.json()) as {
    action?: "create" | "addPhotos";
    name?: string;
    description?: string;
    albumId?: string;
    photoIds?: string[];
  };

  if (body.action === "addPhotos" && body.albumId && Array.isArray(body.photoIds)) {
    addPhotosToAlbum(body.albumId, body.photoIds);
    return NextResponse.json({ ok: true, albums: getAlbums() });
  }

  if (!body.name || !body.name.trim()) {
    return NextResponse.json({ error: "Název alba je povinný" }, { status: 400 });
  }

  const album = createAlbum(body.name, body.description || "");
  if (Array.isArray(body.photoIds) && body.photoIds.length > 0) {
    addPhotosToAlbum(album.id, body.photoIds);
  }
  return NextResponse.json({ album, albums: getAlbums() });
}
