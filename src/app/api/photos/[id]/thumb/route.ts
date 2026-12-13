import { NextRequest, NextResponse } from "next/server";
import { getPhotoById } from "@/lib/db";
import { servePhotoThumb } from "@/lib/media";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const photo = getPhotoById(id);
  if (!photo) {
    return new NextResponse("Not found", { status: 404 });
  }
  return servePhotoThumb(photo);
}
