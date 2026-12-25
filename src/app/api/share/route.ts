import { NextRequest, NextResponse } from "next/server";
import { createShareLink, getDb, getShareLinks } from "@/lib/db";

export async function DELETE(req: NextRequest) {
  const { token } = await req.json();
  if (typeof token !== "string") return NextResponse.json({ error: "Token required" }, { status: 400 });
  getDb().prepare("DELETE FROM share_links WHERE token=?").run(token);
  return NextResponse.json({ links: getShareLinks() });
}

export async function GET() {
  return NextResponse.json({ links: getShareLinks() });
}

export async function POST(req: NextRequest) {
  const body = (await req.json()) as {
    albumId?: string;
    title?: string;
    pin?: string;
    expiresInDays?: number;
    allowOriginals?: boolean;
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
    body.expiresInDays,
    body.allowOriginals === true
  );
  return NextResponse.json({ link, links: getShareLinks() });
}
