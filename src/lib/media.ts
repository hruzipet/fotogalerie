import { Readable } from "node:stream";
import { ZipFile } from "yazl";
import sharp from "sharp";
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
  rangeHeader?: string | null,
  preview = false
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
    // Originals are several MB, so the viewer asks for a screen-sized copy. GIFs would lose animation.
    const isStill = photo.mimeType.startsWith("image/") && photo.mimeType !== "image/gif";
    if (isHeic || (preview && isStill)) {
      const resized = await getDriveThumbnail(photo.driveFileId, 2048);
      if (resized) {
        return new NextResponse(new Uint8Array(resized.buffer), {
          headers: {
            "Content-Type": resized.contentType,
            "Cache-Control": "private, max-age=604800",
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

export async function sharedPreview(photo: Photo, size: number) {
  if (photo.isDemo) return servePhotoThumb(photo);
  const thumb = await getDriveThumbnail(photo.driveFileId, size);
  if (!thumb) return new NextResponse("Preview unavailable", { status: 404 });
  const bytes = await sharp(thumb.buffer).rotate().jpeg().toBuffer();
  return new NextResponse(new Uint8Array(bytes), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store" },
  });
}

async function* zipContent(photo: Photo) {
  if (photo.isDemo) {
    yield Buffer.from(renderDemoSvg(photo.id, false));
    return;
  }
  const response = await fetchDriveFileStream(photo.driveFileId);
  if (!response.ok || !response.body) throw new Error(`Drive download failed (${response.status})`);
  const reader = response.body.getReader();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    await reader.cancel();
  }
}

export async function buildZipResponse(
  photos: Photo[],
  filename: string
): Promise<NextResponse> {
  const zip = new ZipFile();
  const output = zip.outputStream as Readable;
  let current: Readable | undefined;
  output.on("close", () => current?.destroy());
  zip.on("error", (error) => output.destroy(error));
  const used = new Set<string>();
  for (const photo of photos) {
    const raw = photo.isDemo ? photo.name.replace(/\.\w+$/, ".svg") : photo.name;
    const base = raw.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").replace(/^[. ]+/, "") || "photo";
    let name = base;
    let number = 1;
    while (used.has(name.normalize().toLowerCase())) {
      name = base.replace(/(\.[^.]+)?$/, ` (${++number})$1`);
    }
    used.add(name.normalize().toLowerCase());
    zip.addReadStreamLazy(name, { compress: false }, (ready) => {
      if (output.destroyed) return;
      current = Readable.from(zipContent(photo));
      current.on("error", (error) => output.destroy(error));
      ready(null, current);
    });
  }
  zip.end();
  return new NextResponse(Readable.toWeb(output) as ReadableStream<Uint8Array>, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${encodeURIComponent(filename)}"`,
      "Cache-Control": "no-store",
    },
  });
}
