import { NextRequest, NextResponse } from "next/server";
import { geminiStatus } from "@/lib/gemini";
import {
  authorizeGeminiAdmin, modelPattern, readGeminiConfig, saveGeminiConfig,
} from "@/lib/gemini-settings";

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  if (req.headers.get("sec-fetch-site") === "cross-site" ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return error("Use the gallery settings form.", 403);
  }
  if (!authorizeGeminiAdmin(req.headers.get("x-gallery-admin") ?? "")) {
    return error("Invalid administrator code.", 403);
  }
  const body = await req.json().catch(() => null);
  const current = readGeminiConfig();
  if (body?.action === "save") {
    if (typeof body.model !== "string" || typeof body.key !== "string") {
      return error("Enter a Gemini model and API key.", 400);
    }
    const model = body.model.trim().replace(/^models\//, "");
    const key = body.key.trim() || current.key;
    if (!modelPattern.test(model) || !/^[\x21-\x7e]{16,512}$/.test(key)) {
      return error("Check the model ID and API key.", 400);
    }
    // Verify model access without submitting a photo or generating content.
    let response: Response;
    try {
      response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}`, {
        headers: { "x-goog-api-key": key },
        signal: AbortSignal.timeout(10000),
        cache: "no-store",
        redirect: "error",
      });
    } catch {
      return error("Cannot reach Gemini. Settings were not changed.", 502);
    }
    if (!response.ok) return error(`Gemini rejected the key or model (HTTP ${response.status}).`, 422);
    const info = await response.json().catch(() => null);
    if (!Array.isArray(info?.supportedGenerationMethods) || !info.supportedGenerationMethods.includes("generateContent")) {
      return error("Select a Gemini model supporting content generation.", 422);
    }
    saveGeminiConfig({ key, model, enabled: false });
  } else if (body?.action === "enable") {
    if (!current.key || !modelPattern.test(current.model) || current.model !== body.model) {
      return error("Save the model and API key first.", 409);
    }
    const status = geminiStatus();
    if (status.requests >= status.limit) return error("Pilot request limit reached.", 409);
    saveGeminiConfig({ ...current, enabled: true });
  } else if (body?.action === "pause") {
    saveGeminiConfig({ ...current, enabled: false });
  } else if (body?.action === "remove") {
    saveGeminiConfig({ key: "", model: "", enabled: false });
  } else {
    return error("Unknown settings action.", 400);
  }
  return NextResponse.json(geminiStatus(), { headers: { "Cache-Control": "no-store" } });
}
