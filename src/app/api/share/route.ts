import { NextRequest, NextResponse } from "next/server";
import { createShareLink, getShareLinks } from "@/lib/db";

export async function GET() {
  return NextResponse.json({ links: getShareLinks() });
}

export async function POST(req: NextRequest) {
  const body = (await req.json()) as {
    albumId?: string;
    title?: string;
    pin?: string;
    expiresInDays?: number;
  };
  if (!body.albumId || !body.title) {
    return NextResponse.json(
      { error: "albumId a title jsou povinné" },
      { status: 400 }
    );
  }

  const link = createShareLink(
    body.albumId,
    body.title,
    body.pin,
    body.expiresInDays
  );
  return NextResponse.json({ link, links: getShareLinks() });
}
