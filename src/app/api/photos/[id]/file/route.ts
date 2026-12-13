import { NextRequest, NextResponse } from "next/server";
import { getPhotoById } from "@/lib/db";
import { fetchDriveFileStream } from "@/lib/drive";
import { renderDemoSvg } from "@/lib/demo-seed";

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
  const disposition = isDownload
    ? `attachment; filename="${encodeURIComponent(photo.name)}"`
    : `inline; filename="${encodeURIComponent(photo.name)}"`;

  if (photo.isDemo) {
    const svg = renderDemoSvg(photo.id, false);
    const downloadName = photo.name.replace(/\.\w+$/, ".svg");
    return new NextResponse(svg, {
      headers: {
        "Content-Type": "image/svg+xml",
        "Content-Disposition": isDownload
          ? `attachment; filename="${encodeURIComponent(downloadName)}"`
          : disposition,
        "Cache-Control": "public, max-age=86400",
      },
    });
  }

  const upstream = await fetchDriveFileStream(
    photo.driveFileId,
    req.headers.get("range")
  );
  if (!upstream.ok && upstream.status !== 206) {
    return new NextResponse("Failed to fetch from Drive", {
      status: upstream.status,
    });
  }

  const headers = new Headers();
  headers.set(
    "Content-Type",
    upstream.headers.get("content-type") || photo.mimeType
  );
  headers.set("Content-Disposition", disposition);
  const contentLength = upstream.headers.get("content-length");
  if (contentLength) headers.set("Content-Length", contentLength);
  const contentRange = upstream.headers.get("content-range");
  if (contentRange) headers.set("Content-Range", contentRange);
  headers.set("Accept-Ranges", "bytes");

  return new NextResponse(upstream.body, {
    status: upstream.status,
    headers,
  });
}
