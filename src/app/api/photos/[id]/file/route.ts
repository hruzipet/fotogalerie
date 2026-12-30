import { NextRequest, NextResponse } from "next/server";
import { getPhotoById } from "@/lib/db";
import { servePhotoFile } from "@/lib/media";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const photo = getPhotoById(id);
  if (!photo) {
    return new NextResponse("Not found", { status: 404 });
  }

  const isDownload = req.nextUrl.searchParams.get("download") === "1";
  const preview = req.nextUrl.searchParams.get("preview") === "1";
  return servePhotoFile(photo, isDownload, req.headers.get("range"), preview);
}
