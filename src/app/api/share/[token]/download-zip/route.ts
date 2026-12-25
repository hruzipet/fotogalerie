import { NextRequest, NextResponse } from "next/server";
import {
  getValidShareLink,
  queryPhotos,
  verifyShareCookie,
} from "@/lib/db";
import { buildZipResponse } from "@/lib/media";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const link = getValidShareLink(token);
  if (!link) {
    return NextResponse.json(
      { error: "Odkaz neexistuje nebo vypršel" },
      { status: 404 }
    );
  }

  if (link.hasPin) {
    const cookieVal = req.cookies.get(`fg_share_${token}`)?.value;
    if (!verifyShareCookie(token, cookieVal)) {
      return NextResponse.json({ error: "Vyžadován PIN" }, { status: 401 });
    }
  }

  if (!link.allowOriginals) return new NextResponse("Preview only", { status: 403 });
  const photos = queryPhotos({ albumId: link.albumId, limit: -1 });
  return buildZipResponse(photos, `${link.title || "album"}.zip`);
}
