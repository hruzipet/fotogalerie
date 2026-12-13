import { NextRequest, NextResponse } from "next/server";
import { addComment, getComments } from "@/lib/db";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body = (await req.json()) as { author?: string; text?: string };
  if (!body.text || !body.text.trim()) {
    return NextResponse.json({ error: "Text je povinný" }, { status: 400 });
  }
  const comment = addComment(id, body.author || "Rodina", body.text);
  const comments = getComments(id);
  return NextResponse.json({ comment, comments });
}
