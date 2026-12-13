import JSZip from "jszip";
import { NextRequest, NextResponse } from "next/server";
import { getPhotoById } from "@/lib/db";
import { fetchDriveFileStream } from "@/lib/drive";
import { renderDemoSvg } from "@/lib/demo-seed";

export async function POST(req: NextRequest) {
  const body = (await req.json()) as { photoIds?: string[] };
  const ids = Array.isArray(body.photoIds) ? body.photoIds.slice(0, 100) : [];

  if (ids.length === 0) {
    return NextResponse.json({ error: "Vyber alespoň jednu fotku" }, { status: 400 });
  }

  const zip = new JSZip();

  for (const id of ids) {
    const photo = getPhotoById(id);
    if (!photo) continue;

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
      "Content-Disposition": `attachment; filename="rodinne-fotky-${new Date().toISOString().slice(0, 10)}.zip"`,
    },
  });
}
