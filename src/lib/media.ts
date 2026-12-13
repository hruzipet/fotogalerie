import JSZip from "jszip";
import { NextResponse } from "next/server";
import { renderDemoSvg } from "./demo-seed";
import { fetchDriveFileStream, getDriveThumbnail } from "./drive";
import type { Photo } from "./types";

export async function servePhotoThumb(photo: Photo): Promise<NextResponse> {
  if (photo.isDemo) {
    const svg = renderDemoSvg(photo.id, true);
    return new NextResponse(svg, {
      headers: {
        "Content-Type": "image/svg+xml",
        "Cache-Control": "private, max-age=86400",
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
          "Cache-Control": "private, max-age=3600",
        },
      });
    }
    return new NextResponse("Thumbnail unavailable", { status: 404 });
  }

  return new NextResponse(new Uint8Array(thumb.buffer), {
    headers: {
      "Content-Type": thumb.contentType,
      "Cache-Control": "private, max-age=604800",
    },
  });
}

export async function servePhotoFile(
  photo: Photo,
  isDownload: boolean,
  rangeHeader?: string | null
): Promise<NextResponse> {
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
        "Cache-Control": "private, max-age=86400",
      },
    });
  }

  if (!isDownload) {
    const isHeic =
      /\.(heic|heif)$/i.test(photo.name) ||
      photo.mimeType === "image/heic" ||
      photo.mimeType === "image/heif";
    if (isHeic) {
      const preview = await getDriveThumbnail(photo.driveFileId, 2048);
      if (preview) {
        return new NextResponse(new Uint8Array(preview.buffer), {
          headers: {
            "Content-Type": preview.contentType,
            "Cache-Control": "private, max-age=86400",
          },
        });
      }
    }
  }

  const upstream = await fetchDriveFileStream(photo.driveFileId, rangeHeader);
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
  headers.set("Cache-Control", "private, max-age=3600");

  return new NextResponse(upstream.body, {
    status: upstream.status,
    headers,
  });
}

export async function buildZipResponse(
  photos: Photo[],
  filename: string
): Promise<NextResponse> {
  const zip = new JSZip();

  for (const photo of photos.slice(0, 100)) {
    if (photo.isDemo) {
      const svg = renderDemoSvg(photo.id, false);
      const name = photo.name.replace(/\.\w+$/, ".svg");
      zip.file(name, svg);
    } else {
      const res = await fetchDriveFileStream(photo.driveFileId);
      if (res.ok) {
        const buf = await res.arrayBuffer();
        zip.file(photo.name, buf);
      }
    }
  }

  const zipBytes = await zip.generateAsync({ type: "uint8array" });
  return new NextResponse(new Uint8Array(zipBytes), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${encodeURIComponent(filename)}"`,
      "Cache-Control": "no-store",
    },
  });
}
