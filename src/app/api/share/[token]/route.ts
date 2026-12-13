import { NextRequest, NextResponse } from "next/server";
import { queryPhotos, verifyShareLink } from "@/lib/db";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const body = (await req.json().catch(() => ({}))) as { pin?: string };
  const result = verifyShareLink(token, body.pin);

  if (!result.valid || !result.link) {
    return NextResponse.json(
      { valid: false, reason: result.reason, link: result.link },
      { status: result.reason === "PIN_REQUIRED" ? 401 : 404 }
    );
  }

  const photos = queryPhotos({ albumId: result.link.albumId, limit: 500 });
  return NextResponse.json({
    valid: true,
    link: result.link,
    photos,
  });
}
