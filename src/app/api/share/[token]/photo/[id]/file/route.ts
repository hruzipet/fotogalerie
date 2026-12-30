import { NextRequest, NextResponse } from "next/server";
import {
  getPhotoById,
  getValidShareLink,
  isPhotoInAlbum,
  verifyShareCookie,
} from "@/lib/db";
import { servePhotoFile, sharedPreview } from "@/lib/media";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ token: string; id: string }> }
) {
  const { token, id } = await context.params;
  const link = getValidShareLink(token);
  if (!link) {
    return new NextResponse("Invalid or expired share link", { status: 404 });
  }

  if (link.hasPin) {
    const cookieVal = req.cookies.get(`fg_share_${token}`)?.value;
    if (!verifyShareCookie(token, cookieVal)) {
      return new NextResponse("PIN verification required", { status: 401 });
    }
  }

  if (!isPhotoInAlbum(link.albumId, id)) {
    return new NextResponse("Photo not in shared album", { status: 403 });
  }

  const photo = getPhotoById(id);
  if (!photo) {
    return new NextResponse("Not found", { status: 404 });
  }

  const isDownload = req.nextUrl.searchParams.get("download") === "1";
  if (!link.allowOriginals) {
    if (isDownload) return new NextResponse("Preview only", { status: 403 });
    return sharedPreview(photo, 2048);
  }
  const preview = req.nextUrl.searchParams.get("preview") === "1";
  return servePhotoFile(photo, isDownload, req.headers.get("range"), preview);
}
