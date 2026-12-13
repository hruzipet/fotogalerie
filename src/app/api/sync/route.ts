import { NextRequest, NextResponse } from "next/server";
import { isDriveConfigured, setSetting } from "@/lib/db";
import { isGdriveCliAvailable, syncDriveFolder } from "@/lib/drive";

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

  try {
    const result = await syncDriveFolder(body.rootFolderId?.trim(), {
      maxFiles: body.maxFiles ?? 250,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Synchronizace selhala",
      },
      { status: 500 }
    );
  }
}
