import { NextRequest, NextResponse } from "next/server";
import { queryPhotos, signShareCookie, verifyShareLink } from "@/lib/db";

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
  const res = NextResponse.json(
    {
      valid: true,
      link: result.link,
      photos,
    },
    { headers: { "Cache-Control": "no-store" } }
  );

  res.cookies.set(`fg_share_${token}`, signShareCookie(token), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });

  return res;
}
