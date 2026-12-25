import { NextRequest, NextResponse } from "next/server";
import { getPendingAiPhotos } from "@/lib/db";
import { geminiStatus } from "@/lib/gemini";

export async function GET(req: NextRequest) {
  const limit = Math.min(
    200,
    Math.max(1, Number(req.nextUrl.searchParams.get("limit") || 64))
  );
  const data = getPendingAiPhotos(limit);
  return NextResponse.json({ ...data, gemini: geminiStatus() }, { headers: { "Cache-Control": "no-store" } });
}
