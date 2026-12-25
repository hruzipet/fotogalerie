import { NextRequest, NextResponse } from "next/server";
import { queryPhotos, signShareCookie, verifyShareLink } from "@/lib/db";

const MAX_PIN_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const pinAttempts = new Map<string, { count: number; resetAt: number }>();

function getClientIp(req: NextRequest): string {
  return (
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const body = (await req.json().catch(() => ({}))) as { pin?: string };
  const attemptKey = `${getClientIp(req)}::${token}`;
  const now = Date.now();
  const entry = pinAttempts.get(attemptKey);

  if (entry && entry.resetAt > now && entry.count >= MAX_PIN_ATTEMPTS) {
    const retryAfterSec = Math.ceil((entry.resetAt - now) / 1000);
    return NextResponse.json(
      {
        valid: false,
        reason: "Příliš mnoho neplatných pokusů o PIN. Zkus to později.",
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(retryAfterSec),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  const result = verifyShareLink(token, body.pin);

  if (!result.valid || !result.link) {
    if (result.reason === "PIN_REQUIRED" && body.pin && body.pin.trim()) {
      const nextCount =
        entry && entry.resetAt > now ? entry.count + 1 : 1;
      pinAttempts.set(attemptKey, {
        count: nextCount,
        resetAt: entry && entry.resetAt > now ? entry.resetAt : now + LOCKOUT_MS,
      });
    }
    return NextResponse.json(
      { valid: false, reason: result.reason, link: result.link },
      {
        status: result.reason === "PIN_REQUIRED" ? 401 : 404,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  pinAttempts.delete(attemptKey);

  const photos = queryPhotos({ albumId: result.link.albumId, limit: -1 }).map((photo) => ({
    id: photo.id, name: photo.name, takenAt: photo.takenAt, width: photo.width, height: photo.height,
    mimeType: result.link?.allowOriginals ? photo.mimeType : "image/jpeg",
    sizeBytes: photo.sizeBytes, tags: [], aiObjects: [], lat: null, lng: null,
    folderPath: "", cameraMake: null, cameraModel: null, aiCaption: null,
  }));
  const res = NextResponse.json(
    {
      valid: true,
      link: result.link,
      photos,
    },
    { headers: { "Cache-Control": "no-store" } }
  );

  const isHttps =
    req.headers.get("x-forwarded-proto") === "https" ||
    req.nextUrl.protocol === "https:";

  res.cookies.set(`fg_share_${token}`, signShareCookie(token), {
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });

  return res;
}
