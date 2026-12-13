import { NextRequest, NextResponse } from "next/server";
import {
  getComments,
  getPhotoById,
  toggleFavorite,
  updatePhotoTags,
} from "@/lib/db";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const photo = getPhotoById(id);
  if (!photo) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const comments = getComments(id);
  return NextResponse.json({ photo, comments });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body = (await req.json()) as {
    toggleFavorite?: boolean;
    tags?: string[];
  };

  if (body.toggleFavorite) {
    toggleFavorite(id);
  }
  if (Array.isArray(body.tags)) {
    updatePhotoTags(id, body.tags);
  }

  const photo = getPhotoById(id);
  return NextResponse.json({ photo });
}
