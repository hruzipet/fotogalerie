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
    if (photo.mimeType.startsWith("video/")) {
      const fallbackSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480" viewBox="0 0 480 480"><rect width="480" height="480" fill="#18181b"/><circle cx="240" cy="220" r="44" fill="#f59e0b" fill-opacity="0.9"/><polygon points="228,200 228,240 262,220" fill="#09090b"/><text x="240" y="305" text-anchor="middle" fill="#a1a1aa" font-family="system-ui, sans-serif" font-size="18">VIDEO</text></svg>`;
      return new NextResponse(fallbackSvg, {
        headers: {
          "Content-Type": "image/svg+xml",
          "Cache-Control": "public, max-age=3600",
        },
      });
    }
    return new NextResponse("Thumbnail unavailable", { status: 404 });
  }

  return new NextResponse(new Uint8Array(thumb.buffer), {
    headers: {
      "Content-Type": thumb.contentType,
      "Cache-Control": "public, max-age=604800, immutable",
    },
  });
}
