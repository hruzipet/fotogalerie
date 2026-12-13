import { NextRequest, NextResponse } from "next/server";
import { isDriveConfigured, setSetting } from "@/lib/db";
import {
  getSyncProgress,
  isGdriveCliAvailable,
  syncDriveFolder,
} from "@/lib/drive";

export async function GET() {
  return NextResponse.json(getSyncProgress(), {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    rootFolderId?: string;
    maxFiles?: number;
  };

  if (body.rootFolderId && body.rootFolderId.trim()) {
    setSetting("drive_root_folder_id", body.rootFolderId.trim());
  }

  if (!isDriveConfigured() && !(await isGdriveCliAvailable())) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Google Drive OAuth proměnné (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN) zatím nejsou nastaveny v Secretu / .env.",
      },
      { status: 400 }
    );
  }

  const current = getSyncProgress();
  if (current.running) {
    return NextResponse.json({ ok: true, started: false, ...current });
  }

  // Run full sync in background so HTTP request never times out on large archives
  void syncDriveFolder(body.rootFolderId?.trim(), {
    maxFiles: body.maxFiles ?? 0,
  }).catch((err) => {
    console.error("Background Drive sync error:", err);
  });

  return NextResponse.json({
    ok: true,
    started: true,
    ...getSyncProgress(),
  });
}
