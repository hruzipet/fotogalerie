import { NextRequest, NextResponse } from "next/server";
import { getPhotoById } from "@/lib/db";
import { getDriveThumbnail } from "@/lib/drive";
import { renderDemoSvg } from "@/lib/demo-seed";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const photo = getPhotoById(id);
  if (!photo) {
    return new NextResponse("Not found", { status: 404 });
  }

  if (photo.isDemo) {
    const svg = renderDemoSvg(photo.id, true);
    return new NextResponse(svg, {
      headers: {
        "Content-Type": "image/svg+xml",
        "Cache-Control": "public, max-age=86400",
      },
    });
  }

  const thumb = await getDriveThumbnail(photo.driveFileId);
  if (!thumb) {
    return new NextResponse("Thumbnail unavailable", { status: 404 });
  }

  return new NextResponse(new Uint8Array(thumb.buffer), {
    headers: {
      "Content-Type": thumb.contentType,
      "Cache-Control": "public, max-age=604800, immutable",
    },
  });
}
