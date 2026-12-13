import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import {
  getDataDir,
  getDb,
  getRootFolderId,
  getThumbCacheDir,
  isDriveConfigured,
  reconcileLivePhotos,
  setSetting,
  upsertPhoto,
} from "./db";

const execFileAsync = promisify(execFile);

let cachedAccessToken: { token: string; expiresAt: number } | null = null;
let cliAvailableCache: boolean | null = null;

export interface SyncProgress {
  running: boolean;
  syncedCount: number;
  folderCount: number;
  currentFolder: string;
  lastError: string | null;
}

const syncProgress: SyncProgress = {
  running: false,
  syncedCount: 0,
  folderCount: 0,
  currentFolder: "",
  lastError: null,
};

export function getSyncProgress(): SyncProgress {
  return { ...syncProgress };
}

export async function isGdriveCliAvailable(): Promise<boolean> {
  if (cliAvailableCache !== null) return cliAvailableCache;
  try {
    await execFileAsync("gdrive", ["--version"], { timeout: 3000 });
    cliAvailableCache = true;
  } catch {
    cliAvailableCache = false;
  }
  return cliAvailableCache;
}

export async function getGoogleAccessToken(): Promise<string> {
  if (cachedAccessToken && Date.now() < cachedAccessToken.expiresAt - 60_000) {
    return cachedAccessToken.token;
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      "Google Drive credentials (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN) are not configured."
    );
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`OAuth token refresh failed (${res.status}): ${body}`);
  }

  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedAccessToken = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
  };
  return cachedAccessToken.token;
}

interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  createdTime?: string;
  modifiedTime?: string;
  thumbnailLink?: string;
  imageMediaMetadata?: {
    width?: number;
    height?: number;
    time?: string;
    cameraMake?: string;
    cameraModel?: string;
    location?: {
      latitude?: number;
      longitude?: number;
    };
  };
  videoMediaMetadata?: {
    width?: number;
    height?: number;
  };
}

async function listDriveFolderChildren(
  accessToken: string,
  folderId: string
): Promise<DriveFileItem[]> {
  const items: DriveFileItem[] = [];
  let pageToken: string | undefined;

  do {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed = false`,
      fields:
        "nextPageToken, files(id, name, mimeType, size, createdTime, modifiedTime, thumbnailLink, imageMediaMetadata, videoMediaMetadata)",
      pageSize: "200",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });
    if (pageToken) params.set("pageToken", pageToken);

    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Drive API list failed (${res.status}): ${text}`);
    }

    const data = (await res.json()) as {
      files?: DriveFileItem[];
      nextPageToken?: string;
    };
    if (data.files) items.push(...data.files);
    pageToken = data.nextPageToken;
  } while (pageToken);

  return items;
}

async function listDriveFolderViaCli(folderId: string): Promise<DriveFileItem[]> {
  const { stdout } = await execFileAsync(
    "gdrive",
    ["readonly", "ls", folderId, "--json", "--max", "500"],
    { timeout: 30_000, maxBuffer: 10 * 1024 * 1024 }
  );
  const parsed = JSON.parse(stdout.trim() || "[]");
  return Array.isArray(parsed) ? parsed : [];
}

function parseExifDate(exifTime?: string, fallback?: string): string {
  if (exifTime) {
    const normalized = exifTime.replace(/^(\d{4}):(\d{2}):(\d{2})/, "$1-$2-$3");
    const d = new Date(normalized);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return fallback || new Date().toISOString();
}

export async function syncDriveFolder(
  rootFolderId?: string,
  options?: { maxFiles?: number }
): Promise<{ syncedCount: number; folderCount: number }> {
  const useOAuth = isDriveConfigured();
  const useCli = !useOAuth && (await isGdriveCliAvailable());

  if (!useOAuth && !useCli) {
    throw new Error("Google Drive není nakonfigurován.");
  }

  if (syncProgress.running) {
    return {
      syncedCount: syncProgress.syncedCount,
      folderCount: syncProgress.folderCount,
    };
  }

  const targetRoot = rootFolderId || getRootFolderId();
  const accessToken = useOAuth ? await getGoogleAccessToken() : "";
  const maxFiles = options?.maxFiles && options.maxFiles > 0 ? options.maxFiles : 100_000;

  getDb().prepare("DELETE FROM photos WHERE is_demo = 1").run();

  syncProgress.running = true;
  syncProgress.syncedCount = 0;
  syncProgress.folderCount = 0;
  syncProgress.currentFolder = "NAS_ZALOHA";
  syncProgress.lastError = null;

  let syncedCount = 0;
  let folderCount = 0;

  async function walk(folderId: string, folderPath: string, depth: number) {
    if (depth > 8 || syncedCount >= maxFiles) return;
    folderCount++;
    syncProgress.folderCount = folderCount;
    syncProgress.currentFolder = folderPath;

    const children = useOAuth
      ? await listDriveFolderChildren(accessToken, folderId)
      : await listDriveFolderViaCli(folderId);

    // Sort folders descending (so newest years like 2026, 2025 sync first)
    const folders = children
      .filter((c) => c.mimeType === "application/vnd.google-apps.folder")
      .sort((a, b) => b.name.localeCompare(a.name));

    const media = children.filter(
      (c) => c.mimeType.startsWith("image/") || c.mimeType.startsWith("video/")
    );

    for (const item of media) {
      if (syncedCount >= maxFiles) break;
      const meta = item.imageMediaMetadata || item.videoMediaMetadata;
      const imgMeta = item.imageMediaMetadata;
      const fallbackTime = item.createdTime || item.modifiedTime;

      upsertPhoto({
        id: `drv_${item.id}`,
        driveFileId: item.id,
        name: item.name,
        mimeType: item.mimeType,
        folderId,
        folderPath,
        sizeBytes: Number(item.size || 0),
        width: Number(meta?.width || 1600),
        height: Number(meta?.height || 1200),
        takenAt: parseExifDate(imgMeta?.time, fallbackTime),
        createdAt: fallbackTime || new Date().toISOString(),
        cameraMake: imgMeta?.cameraMake || null,
        cameraModel: imgMeta?.cameraModel || null,
        lat: imgMeta?.location?.latitude ?? null,
        lng: imgMeta?.location?.longitude ?? null,
        isDemo: false,
      });
      syncedCount++;
      syncProgress.syncedCount = syncedCount;
    }

    for (const sub of folders) {
      if (syncedCount >= maxFiles) break;
      await walk(sub.id, `${folderPath}/${sub.name}`, depth + 1);
    }
  }

  try {
    await walk(targetRoot, "NAS_ZALOHA", 0);
    reconcileLivePhotos();
    setSetting("last_sync_at", new Date().toISOString());
    return { syncedCount, folderCount };
  } catch (err) {
    syncProgress.lastError =
      err instanceof Error ? err.message : "Synchronizace selhala";
    throw err;
  } finally {
    syncProgress.running = false;
  }
}

function getFullFileCacheDir(): string {
  const dir = path.join(getDataDir(), "cache", "files");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const inFlightThumbs = new Map<
  string,
  Promise<{ buffer: Buffer; contentType: string } | null>
>();

export async function getDriveThumbnail(
  driveFileId: string,
  size = 480
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const key = `${driveFileId}:${size}`;
  const existing = inFlightThumbs.get(key);
  if (existing) return existing;

  const promise = fetchDriveThumbnailInternal(driveFileId, size).finally(() => {
    inFlightThumbs.delete(key);
  });
  inFlightThumbs.set(key, promise);
  return promise;
}

async function fetchDriveThumbnailInternal(
  driveFileId: string,
  size = 480
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const cacheDir = getThumbCacheDir();
  const cacheFile = size === 480 ? `${driveFileId}.jpg` : `${driveFileId}_s${size}.jpg`;
  const cachePath = path.join(cacheDir, cacheFile);

  if (fs.existsSync(cachePath)) {
    return {
      buffer: fs.readFileSync(cachePath),
      contentType: "image/jpeg",
    };
  }

  if (isDriveConfigured()) {
    const accessToken = await getGoogleAccessToken();
    const metaRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        driveFileId
      )}?fields=thumbnailLink&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );

    if (!metaRes.ok) return null;
    const meta = (await metaRes.json()) as { thumbnailLink?: string };
    if (!meta.thumbnailLink) return null;

    const thumbUrl = meta.thumbnailLink.replace(/=s\d+$/, `=s${size}`);
    const imgRes = await fetch(thumbUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!imgRes.ok) return null;

    const arrayBuf = await imgRes.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    fs.writeFileSync(cachePath, buffer);

    return {
      buffer,
      contentType: imgRes.headers.get("content-type") || "image/jpeg",
    };
  }

  if (await isGdriveCliAvailable()) {
    await execFileAsync(
      "gdrive",
      ["readonly", "download", driveFileId, "--out", cachePath],
      { timeout: 30_000 }
    );
    if (fs.existsSync(cachePath)) {
      return {
        buffer: fs.readFileSync(cachePath),
        contentType: "image/jpeg",
      };
    }
  }

  return null;
}

export async function fetchDriveFileStream(
  driveFileId: string,
  rangeHeader?: string | null
): Promise<Response> {
  if (isDriveConfigured()) {
    const accessToken = await getGoogleAccessToken();
    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
    };
    if (rangeHeader) headers["Range"] = rangeHeader;

    return fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        driveFileId
      )}?alt=media&supportsAllDrives=true`,
      { headers }
    );
  }

  if (await isGdriveCliAvailable()) {
    const cachePath = path.join(getFullFileCacheDir(), driveFileId);
    if (!fs.existsSync(cachePath)) {
      await execFileAsync(
        "gdrive",
        ["readonly", "download", driveFileId, "--out", cachePath],
        { timeout: 60_000 }
      );
    }
    const buf = fs.readFileSync(cachePath);
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Length": String(buf.length),
      },
    });
  }

  return new Response("Drive not configured", { status: 500 });
}
