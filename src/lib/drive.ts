import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import {
  archiveMonth,
  getDataDir,
  getDb,
  getRootFolderId,
  getSetting,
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

// Instrumentation and HTTP handlers may load separate copies in the same Node process.
const runtime: typeof globalThis & { galleryDriveProgress?: SyncProgress } = globalThis;
const syncProgress = runtime.galleryDriveProgress ??= {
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
  md5Checksum?: string;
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
        "nextPageToken, files(id, name, mimeType, size, createdTime, modifiedTime, md5Checksum, thumbnailLink, imageMediaMetadata, videoMediaMetadata)",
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

function driveItemToPhoto(item: DriveFileItem, folderId: string, folderPath: string) {
  const meta = item.imageMediaMetadata || item.videoMediaMetadata;
  const imgMeta = item.imageMediaMetadata;
  const fallbackTime = item.createdTime || item.modifiedTime;
  return {
    id: `drv_${item.id}`,
    driveFileId: item.id,
    name: item.name,
    mimeType: item.mimeType,
    folderId,
    folderPath,
    sizeBytes: Number(item.size || 0),
    width: Number(meta?.width || 1600),
    height: Number(meta?.height || 1200),
    takenAt: parseExifDate(imgMeta?.time, archiveMonth(folderPath) ?? fallbackTime),
    createdAt: fallbackTime || new Date().toISOString(),
    cameraMake: imgMeta?.cameraMake || null,
    cameraModel: imgMeta?.cameraModel || null,
    lat: imgMeta?.location?.latitude ?? null,
    lng: imgMeta?.location?.longitude ?? null,
    isDemo: false,
  };
}

function importDriveItem(item: DriveFileItem, folderId: string, pathName: string, incremental: boolean) {
  const db = getDb();
  const photo = driveItemToPhoto(item, folderId, pathName);
  const previous = db.prepare("SELECT content_revision, size_bytes FROM photos WHERE id=?").get(photo.id);
  const revision = item.md5Checksum || item.modifiedTime;
  upsertPhoto(photo);
  if (!revision) return;
  const changed = previous && (previous.content_revision
    ? previous.content_revision !== revision
    : previous.size_bytes !== photo.sizeBytes);
  db.prepare("UPDATE photos SET content_revision=? WHERE id=?").run(revision, photo.id);
  if (changed) {
    db.prepare("UPDATE photos SET ai_embedding=NULL, ai_model=NULL, ai_caption=NULL, ai_objects='[]', clip_retry_at=NULL WHERE id=?").run(photo.id);
    db.prepare("DELETE FROM gemini_jobs WHERE photo_id=?").run(photo.id);
  }
  // Full crawls establish a baseline; never queue the historical archive.
  if (incremental && (!previous || changed) && item.mimeType.startsWith("image/")) {
    db.prepare("INSERT INTO gemini_jobs(photo_id, revision) VALUES (?, ?)").run(photo.id, revision);
  }
}

async function driveGet<T>(accessToken: string, url: string): Promise<T> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(`Drive API failed (${res.status}): ${await res.text()}`);
  return (await res.json()) as T;
}

async function fetchStartPageToken(accessToken: string): Promise<string> {
  const data = await driveGet<{ startPageToken: string }>(
    accessToken,
    "https://www.googleapis.com/drive/v3/changes/startPageToken?supportsAllDrives=true"
  );
  return data.startPageToken;
}

interface ChangeEntry {
  fileId: string;
  removed?: boolean;
  file?: DriveFileItem & { trashed?: boolean; parents?: string[] };
}

export function hasIncrementalBaseline(): boolean {
  return Boolean(getSetting("drive_changes_token")) && getSetting("drive_changes_root") === getRootFolderId();
}

/** Applies only what changed in Drive since the last sync; returns null when a full sync is needed. */
export async function syncDriveChanges(
  rootFolderId?: string
): Promise<{ added: number; removed: number } | null> {
  const token = getSetting("drive_changes_token");
  if (!isDriveConfigured() || !token) return null;
  if (syncProgress.running) return { added: 0, removed: 0 };

  const targetRoot = rootFolderId || getRootFolderId();
  // A token from a different root says nothing about this tree: force a full sync
  if (getSetting("drive_changes_root") !== targetRoot) return null;
  let accessToken: string;
  const db = getDb();

  syncProgress.running = true;
  syncProgress.syncedCount = 0;
  syncProgress.folderCount = 0;
  syncProgress.currentFolder = "Kontrola nových změn";
  syncProgress.lastError = null;

  // Resolved live per run; folderId -> path under the root, or null when outside it
  const pathCache = new Map<string, string | null>();
  pathCache.set(targetRoot, "NAS_ZALOHA");

  async function resolveFolderPath(folderId: string): Promise<string | null> {
    if (pathCache.has(folderId)) return pathCache.get(folderId)!;
    const folder = await driveGet<{ name: string; parents?: string[] }>(
      accessToken,
      `https://www.googleapis.com/drive/v3/files/${folderId}?fields=name,parents&supportsAllDrives=true`
    ).catch((err: Error) => {
      // Only "gone/no access" means outside the tree; anything else must not delete photos
      if (/\((403|404)\)/.test(err.message)) return null;
      throw err;
    });
    const parent = folder?.parents?.[0];
    const parentPath = parent ? await resolveFolderPath(parent) : null;
    const resolved = folder && parentPath ? `${parentPath}/${folder.name}` : null;
    pathCache.set(folderId, resolved);
    return resolved;
  }

  let added = 0;
  let removed = 0;
  try {
    accessToken = await getGoogleAccessToken();
    let pageToken: string | undefined = token;
    let newToken: string | undefined;
    const fields =
      "nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,mimeType,size,createdTime,modifiedTime,md5Checksum,trashed,parents,imageMediaMetadata,videoMediaMetadata))";

    while (pageToken) {
      const params: URLSearchParams = new URLSearchParams({
        pageToken,
        fields,
        pageSize: "500",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
      });
      const page: {
        nextPageToken?: string;
        newStartPageToken?: string;
        changes?: ChangeEntry[];
      } = await driveGet<{
        nextPageToken?: string;
        newStartPageToken?: string;
        changes?: ChangeEntry[];
      }>(accessToken, `https://www.googleapis.com/drive/v3/changes?${params}`);

      for (const ch of page.changes ?? []) {
        const file = ch.file;
        if (ch.removed || file?.trashed) {
          const res = db.prepare("DELETE FROM photos WHERE drive_file_id = ?").run(ch.fileId);
          removed += Number(res.changes);
          continue;
        }
        if (!file || !(file.mimeType.startsWith("image/") || file.mimeType.startsWith("video/"))) {
          continue;
        }
        const parent = file.parents?.[0];
        const folderPath = parent ? await resolveFolderPath(parent) : null;
        if (!parent || !folderPath) {
          // Moved out of the synced tree: drop it rather than keep a stale copy
          const res = db.prepare("DELETE FROM photos WHERE drive_file_id = ?").run(ch.fileId);
          removed += Number(res.changes);
          continue;
        }
        db.exec("BEGIN");
        try {
          importDriveItem(file, parent, folderPath, true);
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
        added++;
        syncProgress.syncedCount = added;
      }
      pageToken = page.nextPageToken;
      if (page.newStartPageToken) newToken = page.newStartPageToken;
    }

    if (added || removed) reconcileLivePhotos();
    if (newToken) setSetting("drive_changes_token", newToken);
    setSetting("last_sync_at", new Date().toISOString());
    return { added, removed };
  } catch (err) {
    syncProgress.lastError = err instanceof Error ? err.message : "Synchronizace selhala";
    throw err;
  } finally {
    syncProgress.running = false;
  }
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
  let accessToken: string;
  const maxFiles = options?.maxFiles && options.maxFiles > 0 ? options.maxFiles : Infinity;

  getDb().prepare("DELETE FROM photos WHERE is_demo = 1").run();

  syncProgress.running = true;
  syncProgress.syncedCount = 0;
  syncProgress.folderCount = 0;
  syncProgress.currentFolder = "NAS_ZALOHA";
  syncProgress.lastError = null;

  let syncedCount = 0;
  let folderCount = 0;

  async function walk(folderId: string, folderPath: string, depth: number) {
    if (syncedCount >= maxFiles) return;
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

    const db = getDb();
    db.exec("BEGIN");
    try {
      for (const item of media) {
        if (syncedCount >= maxFiles) break;
        importDriveItem(item, folderId, folderPath, false);
        syncedCount++;
        syncProgress.syncedCount = syncedCount;
      }
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }

    for (const sub of folders) {
      if (syncedCount >= maxFiles) break;
      await walk(sub.id, `${folderPath}/${sub.name}`, depth + 1);
    }
  }

  try {
    accessToken = useOAuth ? await getGoogleAccessToken() : "";
    // Taken before the walk so changes made during a long crawl are not missed.
    const changesToken = useOAuth ? await fetchStartPageToken(accessToken) : null;
    await walk(targetRoot, "NAS_ZALOHA", 0);
    reconcileLivePhotos();
    setSetting("last_sync_at", new Date().toISOString());
    // A capped crawl is incomplete, so it must not become the incremental baseline
    if (changesToken && syncedCount < maxFiles) {
      setSetting("drive_changes_token", changesToken);
      setSetting("drive_changes_root", targetRoot);
    }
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
  const revision = getDb().prepare("SELECT content_revision FROM photos WHERE drive_file_id=?").get(driveFileId)?.content_revision;
  const suffix = revision ? `_${String(revision).replace(/[^a-zA-Z0-9]/g, "")}` : "";
  const key = `${driveFileId}${suffix}:${size}`;
  const existing = inFlightThumbs.get(key);
  if (existing) return existing;

  const promise = fetchDriveThumbnailInternal(driveFileId, size, suffix).finally(() => {
    inFlightThumbs.delete(key);
  });
  inFlightThumbs.set(key, promise);
  return promise;
}

async function fetchDriveThumbnailInternal(
  driveFileId: string,
  size: number,
  suffix: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const cacheDir = getThumbCacheDir();
  const cacheFile = `${driveFileId}${suffix}${size === 480 ? "" : `_s${size}`}.jpg`;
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

    if (metaRes.status === 429) return null;
    const meta: { thumbnailLink?: string } = metaRes.ok ? await metaRes.json() : {};
    const imgRes = meta.thumbnailLink
      ? await fetch(meta.thumbnailLink.replace(/=s\d+$/, `=s${size}`), {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
      : null;
    if (!imgRes?.ok) {
      if (size !== 480 || imgRes?.status === 429) return null;
      const jpeg = getDb().prepare(`
        SELECT 1 FROM photos WHERE drive_file_id=? AND mime_type='image/jpeg'
        AND size_bytes BETWEEN 1 AND 10485760
      `).get(driveFileId);
      if (!jpeg) return null;
      const original = await fetchDriveFileStream(driveFileId);
      if (!original.ok) return null;
      const buffer = await sharp(Buffer.from(await original.arrayBuffer()), { limitInputPixels: 32000000 })
        .rotate().resize(size, size, { fit: "inside", withoutEnlargement: true }).jpeg().toBuffer();
      fs.writeFileSync(cachePath, buffer);
      return { buffer, contentType: "image/jpeg" };
    }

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
