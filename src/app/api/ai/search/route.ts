import { NextRequest, NextResponse } from "next/server";
import { searchByEmbedding } from "@/lib/db";

export async function POST(req: NextRequest) {
  const body = (await req.json()) as {
    vector?: number[];
    limit?: number;
  };

  if (!Array.isArray(body.vector) || body.vector.length === 0) {
    return NextResponse.json(
      { error: "vector je povinný" },
      { status: 400 }
    );
  }

  const photos = searchByEmbedding(body.vector, body.limit ?? 60);
  return NextResponse.json({ photos });
}
