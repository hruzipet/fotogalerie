import { NextRequest, NextResponse } from "next/server";
import { saveAiEmbeddings } from "@/lib/db";

export async function POST(req: NextRequest) {
  const body = (await req.json()) as {
    model?: string;
    items?: {
      id: string;
      embedding: number[];
      tags?: string[];
      caption?: string;
    }[];
  };

  if (!body.model || !Array.isArray(body.items)) {
    return NextResponse.json(
      { error: "model a items jsou povinné" },
      { status: 400 }
    );
  }

  const updated = saveAiEmbeddings(body.model, body.items);
  return NextResponse.json({ ok: true, updated });
}
