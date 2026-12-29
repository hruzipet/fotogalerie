import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CLIP_MODEL, CLIP_TAGS_VERSION, clipTags } from "./clip-tags";
import { searchConditions, searchContent } from "./search";
import type {
  Album,
  FolderSummary,
  GalleryStats,
  Photo,
  PhotoComment,
  ShareLink,
} from "./types";

export function getDataDir(): string {
  return process.env.DATA_DIR || path.join(process.cwd(), "data");
}

export function getThumbCacheDir(): string {
  const dir = path.join(getDataDir(), "cache", "thumbs");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

let dbInstance: DatabaseSync | null = null;

export function archiveMonth(folderPath: string): string | undefined {
  const match = /(?:^|\/)((?:19|20)\d{2})\/(0[1-9]|1[0-2])$/.exec(folderPath);
  return match ? `${match[1]}-${match[2]}` : undefined;
}

// Recomputes automatic tags from stored embeddings whenever the classifier changes.
export function retagPhotos(db: DatabaseSync): void {
  const done = db.prepare("SELECT value FROM settings WHERE key='clip_tags_version'").get();
  if (done?.value === CLIP_TAGS_VERSION) return;
  const select = db.prepare(`
    SELECT rowid AS row_id, ai_embedding FROM photos
    WHERE rowid > ? AND ai_model = ? AND is_demo = 0 AND ai_embedding IS NOT NULL
    ORDER BY rowid LIMIT 1000
  `);
  const update = db.prepare("UPDATE photos SET ai_objects = ?, ai_caption = ? WHERE rowid = ?");
  db.exec("BEGIN IMMEDIATE");
  try {
    let last = 0;
    for (let rows = select.all(last, CLIP_MODEL); rows.length; rows = select.all(last, CLIP_MODEL)) {
      for (const row of rows) {
        const tags = clipTags(new Float32Array(new Uint8Array(row.ai_embedding as Uint8Array).buffer));
        update.run(JSON.stringify(tags), tags.join(", ") || null, row.row_id);
        last = Number(row.row_id);
      }
    }
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('clip_tags_version', ?)").run(CLIP_TAGS_VERSION);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  const dataDir = getDataDir();
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "gallery.db");

  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS photos (
      id TEXT PRIMARY KEY,
      drive_file_id TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      folder_id TEXT NOT NULL,
      folder_path TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      taken_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      camera_make TEXT,
      camera_model TEXT,
      lat REAL,
      lng REAL,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      tags TEXT NOT NULL DEFAULT '[]',
      ai_caption TEXT,
      ai_objects TEXT NOT NULL DEFAULT '[]',
      is_demo INTEGER NOT NULL DEFAULT 0,
      live_video_id TEXT,
      is_live_companion INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_photos_taken_at ON photos(taken_at DESC);
    CREATE INDEX IF NOT EXISTS idx_photos_folder_id ON photos(folder_id);
    CREATE INDEX IF NOT EXISTS idx_photos_favorite ON photos(is_favorite);
    CREATE INDEX IF NOT EXISTS idx_photos_live_taken ON photos(is_live_companion, taken_at DESC);
    CREATE INDEX IF NOT EXISTS idx_photos_year_month ON photos(substr(taken_at, 1, 4), substr(taken_at, 6, 2), is_live_companion);

    CREATE TABLE IF NOT EXISTS albums (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      cover_photo_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS album_photos (
      album_id TEXT NOT NULL,
      photo_id TEXT NOT NULL,
      added_at TEXT NOT NULL,
      PRIMARY KEY (album_id, photo_id),
      FOREIGN KEY (album_id) REFERENCES albums(id) ON DELETE CASCADE,
      FOREIGN KEY (photo_id) REFERENCES photos(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS photo_comments (
      id TEXT PRIMARY KEY,
      photo_id TEXT NOT NULL,
      author TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (photo_id) REFERENCES photos(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS share_links (
      token TEXT PRIMARY KEY,
      album_id TEXT NOT NULL,
      title TEXT NOT NULL,
      pin_hash TEXT,
      expires_at TEXT,
      created_at TEXT NOT NULL,
      views INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (album_id) REFERENCES albums(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS gemini_jobs (
      photo_id TEXT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
      revision TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      retry_at INTEGER NOT NULL DEFAULT 0,
      model TEXT, caption TEXT, objects TEXT, error TEXT, completed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS photo_search (
      photo_id TEXT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
      content TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS search_dirty (
      photo_id TEXT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE
    );
    CREATE TRIGGER IF NOT EXISTS queue_photo_search AFTER INSERT ON photos
    BEGIN INSERT INTO search_dirty VALUES (NEW.id) ON CONFLICT DO NOTHING; END;
    CREATE TRIGGER IF NOT EXISTS invalidate_photo_search
    AFTER UPDATE OF name, folder_path, taken_at, tags, ai_objects, ai_caption, camera_model ON photos
    BEGIN INSERT INTO search_dirty VALUES (NEW.id) ON CONFLICT DO NOTHING; END;
    CREATE TRIGGER IF NOT EXISTS invalidate_gemini_search
    AFTER UPDATE OF caption, objects ON gemini_jobs
    BEGIN INSERT INTO search_dirty VALUES (NEW.photo_id) ON CONFLICT DO NOTHING; END;

    CREATE TABLE IF NOT EXISTS geocode_cache (
      query TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      radius_deg REAL NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // Safe migrations for existing databases
  if (!db.prepare("PRAGMA table_info(share_links)").all().some(r => r.name === "allow_originals")) {
    db.exec("ALTER TABLE share_links ADD COLUMN allow_originals INTEGER NOT NULL DEFAULT 1");
  }
  const cols = db.prepare("PRAGMA table_info(photos)").all() as { name: string }[];
  const colNames = new Set(cols.map((c) => c.name));
  if (!colNames.has("live_video_id")) {
    db.exec("ALTER TABLE photos ADD COLUMN live_video_id TEXT;");
  }
  if (!colNames.has("is_live_companion")) {
    db.exec(
      "ALTER TABLE photos ADD COLUMN is_live_companion INTEGER NOT NULL DEFAULT 0;"
    );
  }
  if (!colNames.has("ai_embedding")) {
    db.exec("ALTER TABLE photos ADD COLUMN ai_embedding BLOB;");
  }
  if (!colNames.has("ai_model")) {
    db.exec("ALTER TABLE photos ADD COLUMN ai_model TEXT;");
  }
  if (!colNames.has("content_revision")) {
    db.exec("ALTER TABLE photos ADD COLUMN content_revision TEXT");
  }
  if (!colNames.has("clip_retry_at")) {
    db.exec("ALTER TABLE photos ADD COLUMN clip_retry_at INTEGER");
    db.exec("UPDATE photos SET clip_retry_at=0 WHERE ai_embedding=zeroblob(2048)");
  }

  if (!db.prepare("SELECT 1 FROM settings WHERE key='archive_month_v1'").get()) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const rows = db.prepare("SELECT id, folder_path FROM photos WHERE taken_at=created_at AND is_demo=0").all();
      const update = db.prepare("UPDATE photos SET taken_at=? WHERE id=?");
      for (const row of rows) {
        const month = archiveMonth(String(row.folder_path));
        if (month) update.run(month, row.id);
      }
      db.exec("INSERT INTO settings (key, value) VALUES ('archive_month_v1', '1'); COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  retagPhotos(db);
  dbInstance = db;
  const reconcileVer = db
    .prepare("SELECT value FROM settings WHERE key = 'live_reconcile_version'")
    .get() as { value: string } | undefined;
  if (reconcileVer?.value !== "3") {
    reconcileLivePhotos(db);
    db.prepare(
      "INSERT INTO settings (key, value) VALUES ('live_reconcile_version', '3') ON CONFLICT(key) DO UPDATE SET value = '3'"
    ).run();
  }
  return db;
}

export function reconcileLivePhotos(dbArg?: DatabaseSync): void {
  const db = dbArg || getDb();
  const rows = db
    .prepare(
      `SELECT id, folder_id, name, mime_type, size_bytes,
        CASE WHEN length(taken_at)=7 THEN created_at ELSE taken_at END AS taken_at,
        created_at, live_video_id, is_live_companion FROM photos`
    )
    .all() as {
    id: string;
    folder_id: string;
    name: string;
    mime_type: string;
    size_bytes: number;
    taken_at: string;
    created_at: string;
    live_video_id: string | null;
    is_live_companion: number;
  }[];

  const folderStemKey = (folderId: string, name: string) =>
    `${folderId}::${name.replace(/\.[^.]+$/, "").toLowerCase()}`;

  type MediaRow = (typeof rows)[number];
  const movies = new Map<string, MediaRow | null>();
  const images = new Map<string, MediaRow | null>();

  for (const r of rows) {
    const key = folderStemKey(r.folder_id, r.name);
    if (r.mime_type.startsWith("image/")) {
      images.set(key, images.has(key) ? null : r);
    } else if (r.mime_type.startsWith("video/") && /\.mov$/i.test(r.name)) {
      movies.set(key, movies.has(key) ? null : r);
    }
  }

  const pairs = new Map<string, string>();
  const companions = new Set<string>();
  for (const [key, movie] of movies) {
    const image = images.get(key);
    if (!image || !movie || movie.size_bytes <= 0 || movie.size_bytes > 15 * 1024 * 1024) continue;
    const hours = Math.abs(Date.parse(movie.taken_at) - Date.parse(image.taken_at)) / 3600000;
    // Drive often dates archived MOVs by upload, while the photo retains its EXIF capture date.
    const importedTogether = movie.taken_at === movie.created_at &&
      /\.(heic|heif|jpe?g)$/i.test(image.name) &&
      Math.abs(Date.parse(movie.created_at) - Date.parse(image.created_at)) <= 86400000;
    if (hours <= 72 || importedTogether) {
      pairs.set(image.id, movie.id);
      companions.add(movie.id);
    }
  }

  const update = db.prepare("UPDATE photos SET live_video_id=?, is_live_companion=? WHERE id=?");
  db.exec("BEGIN");
  try {
    for (const r of rows) {
      const videoId = pairs.get(r.id) ?? null;
      const companion = Number(companions.has(r.id));
      if (r.live_video_id !== videoId || r.is_live_companion !== companion) {
        update.run(videoId, companion, r.id);
      }
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

function rowToPhoto(row: Record<string, unknown>): Photo {
  return {
    id: String(row.id),
    driveFileId: String(row.drive_file_id),
    name: String(row.name),
    mimeType: String(row.mime_type),
    folderId: String(row.folder_id),
    folderPath: String(row.folder_path),
    sizeBytes: Number(row.size_bytes ?? 0),
    width: Number(row.width ?? 0),
    height: Number(row.height ?? 0),
    takenAt: String(row.taken_at),
    createdAt: String(row.created_at),
    cameraMake: row.camera_make ? String(row.camera_make) : null,
    cameraModel: row.camera_model ? String(row.camera_model) : null,
    lat: row.lat !== null && row.lat !== undefined ? Number(row.lat) : null,
    lng: row.lng !== null && row.lng !== undefined ? Number(row.lng) : null,
    isFavorite: Number(row.is_favorite) === 1,
    tags: safeJsonArray(row.tags),
    aiCaption: row.gemini_caption ? String(row.gemini_caption) : row.ai_caption ? String(row.ai_caption) : null,
    aiObjects: [...new Set([...safeJsonArray(row.ai_objects), ...safeJsonArray(row.gemini_objects)])],
    isDemo: Number(row.is_demo) === 1,
    liveVideoId: row.live_video_id ? String(row.live_video_id) : null,
  };
}

function safeJsonArray(val: unknown): string[] {
  if (typeof val !== "string") return [];
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function getSetting(key: string): string | null {
  const db = getDb();
  const row = db
    .prepare("SELECT value FROM settings WHERE key = ?")
    .get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

export function setSetting(key: string, value: string): void {
  const db = getDb();
  db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(key, value);
}

export function isDriveConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.GOOGLE_REFRESH_TOKEN
  );
}

export function getRootFolderId(): string {
  return (
    getSetting("drive_root_folder_id") ||
    process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID ||
    "17hygzdLK9irFMJnUjG2btnpoxShFHFjq"
  );
}

export interface PhotoQueryOptions {
  folderId?: string;
  albumId?: string;
  favoritesOnly?: boolean;
  onThisDay?: boolean;
  hasGps?: boolean;
  lat?: number;
  lng?: number;
  radiusDeg?: number;
  mediaType?: "all" | "image" | "video";
  year?: string;
  month?: string;
  startMonth?: string;
  sort?: "newest" | "oldest" | "largest";
  search?: string;
  contentIds?: string[];
  limit?: number;
  offset?: number;
}

function addSearch(
  text: string,
  conditions: string[],
  params: (string | number)[],
  table: "p" | "photos",
  contentIds?: string[]
) {
  const db = getDb();
  const missing = db.prepare(`
    SELECT p.id, concat_ws(' ', p.name, p.folder_path, p.taken_at, p.tags,
      p.ai_objects, p.ai_caption, p.camera_model, g.caption, g.objects) AS content
    FROM search_dirty d JOIN photos p ON p.id=d.photo_id
    LEFT JOIN gemini_jobs g ON g.photo_id=p.id
  `);
  const insert = db.prepare("INSERT OR REPLACE INTO photo_search VALUES (?, ?)");
  db.exec("BEGIN IMMEDIATE");
  try {
    if (!getSetting("search_index_v2")) {
      db.exec("INSERT OR IGNORE INTO search_dirty SELECT id FROM photos");
      setSetting("search_index_v2", "1");
    }
    for (const row of missing.iterate()) {
      insert.run(row.id, searchContent(String(row.content)));
    }
    db.exec("DELETE FROM search_dirty");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  const search = searchConditions(text, table, contentIds);
  conditions.push(...search.conditions);
  params.push(...search.params);
}

function buildPhotoWhere(opts: PhotoQueryOptions): {
  joinClause: string;
  whereClause: string;
  params: (string | number)[];
} {
  const conditions: string[] = ["p.is_live_companion = 0"];
  const params: (string | number)[] = [];

  if (opts.folderId) {
    conditions.push("p.folder_id = ?");
    params.push(opts.folderId);
  }
  if (opts.favoritesOnly) {
    conditions.push("p.is_favorite = 1");
  }
  if (opts.hasGps) {
    conditions.push("p.lat IS NOT NULL AND p.lng IS NOT NULL");
  }
  if (opts.lat !== undefined && opts.lng !== undefined) {
    if (opts.hasGps && opts.radiusDeg === undefined) {
      // Same cell as getGpsClusters, so a map marker opens exactly the photos it counts.
      conditions.push("ROUND(p.lat, 2) = ? AND ROUND(p.lng, 2) = ?");
      params.push(opts.lat, opts.lng);
    } else {
      const r = opts.radiusDeg ?? 0.02;
      conditions.push("p.lat BETWEEN ? AND ? AND p.lng BETWEEN ? AND ?");
      params.push(opts.lat - r, opts.lat + r, opts.lng - r, opts.lng + r);
    }
  }
  if (opts.mediaType === "image") {
    conditions.push("p.mime_type LIKE 'image/%'");
  } else if (opts.mediaType === "video") {
    conditions.push("p.mime_type LIKE 'video/%'");
  }
  if (opts.year) {
    conditions.push("substr(p.taken_at, 1, 4) = ?");
    params.push(opts.year);
  }
  if (opts.month) {
    conditions.push("substr(p.taken_at, 6, 2) = ?");
    params.push(opts.month.padStart(2, "0"));
  }
  if (opts.startMonth) {
    const ascending = opts.sort === "oldest";
    conditions.push(ascending ? "p.taken_at >= ?" : "p.taken_at < ?");
    // ISO timestamps for the selected month sort before the next month prefix.
    const [year, month] = opts.startMonth.split("-").map(Number);
    const nextMonth = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
    params.push(ascending ? opts.startMonth : nextMonth);
  }
  if (opts.onThisDay) {
    const now = new Date();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    conditions.push("substr(p.taken_at, 6, 5) = ?");
    params.push(`${mm}-${dd}`);
  }
  if (opts.search && opts.search.trim()) {
    addSearch(opts.search, conditions, params, "p", opts.contentIds);
  }

  let joinClause = "";
  if (opts.albumId) {
    joinClause = "INNER JOIN album_photos ap ON ap.photo_id = p.id";
    conditions.push("ap.album_id = ?");
    params.push(opts.albumId);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  return { joinClause, whereClause, params };
}

export function countPhotos(opts: PhotoQueryOptions = {}): number {
  const db = getDb();
  const { joinClause, whereClause, params } = buildPhotoWhere(opts);
  const row = db
    .prepare(`SELECT COUNT(*) AS c FROM photos p ${joinClause} ${whereClause}`)
    .get(...params) as { c: number };
  return Number(row?.c ?? 0);
}

export function queryPhotos(opts: PhotoQueryOptions = {}): Photo[] {
  const db = getDb();
  const { joinClause, whereClause, params } = buildPhotoWhere(opts);

  const limit = opts.limit ?? 200;
  const offset = opts.offset ?? 0;

  const orderBy =
    opts.sort === "oldest"
      ? "p.taken_at ASC, p.name ASC"
      : opts.sort === "largest"
        ? "p.size_bytes DESC, p.taken_at DESC"
        : "p.taken_at DESC, p.name ASC";

  const sql = `
    SELECT p.id, p.name, p.drive_file_id, p.mime_type, p.folder_id, p.folder_path,
      p.size_bytes, p.width, p.height, p.taken_at, p.created_at, p.camera_make,
      p.camera_model, p.lat, p.lng, p.is_favorite, p.tags, p.ai_caption, p.ai_objects,
      p.is_demo, p.live_video_id, g.caption AS gemini_caption, g.objects AS gemini_objects
    FROM photos p
    LEFT JOIN gemini_jobs g ON g.photo_id = p.id
    ${joinClause}
    ${whereClause}
    ORDER BY ${orderBy}, p.id
    LIMIT ? OFFSET ?
  `;
  params.push(limit, offset);

  const rows = db.prepare(sql).all(...params) as Record<string, unknown>[];
  return rows.map(rowToPhoto);
}

export interface MonthSummary {
  month: string;
  count: number;
  coverPhotoIds: string[];
}

export function getMonthSummaries(
  year: string,
  mediaType?: "all" | "image" | "video"
): MonthSummary[] {
  const db = getDb();
  const typeCond =
    mediaType === "image"
      ? "AND mime_type LIKE 'image/%'"
      : mediaType === "video"
        ? "AND mime_type LIKE 'video/%'"
        : "";

  const rows = db
    .prepare(`
      SELECT
        substr(taken_at, 6, 2) AS m,
        COUNT(*) AS cnt,
        MAX(id) AS cover_id
      FROM photos
      WHERE substr(taken_at, 1, 4) = ? AND is_live_companion = 0 ${typeCond}
      GROUP BY m
      ORDER BY m DESC
    `)
    .all(year) as { m: string; cnt: number; cover_id: string }[];

  return rows
    .filter((r) => /^\d{2}$/.test(r.m))
    .map((r) => ({
      month: r.m,
      count: Number(r.cnt),
      coverPhotoIds: r.cover_id ? [String(r.cover_id)] : [],
    }));
}

export function getOnThisDayPhotos(
  maxPerYear = 2,
  maxTotal = 30
): Photo[] {
  const db = getDb();
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const mmdd = `${mm}-${dd}`;

  const rows = db
    .prepare(`
      SELECT *
      FROM photos
      WHERE is_live_companion = 0 AND substr(taken_at, 6, 5) = ?
      ORDER BY substr(taken_at, 1, 4) DESC, is_favorite DESC, taken_at DESC
    `)
    .all(mmdd) as Record<string, unknown>[];

  const perYearCount = new Map<string, number>();
  const picked: Photo[] = [];

  for (const row of rows) {
    const year = String(row.taken_at).slice(0, 4);
    const cnt = perYearCount.get(year) ?? 0;
    if (cnt >= maxPerYear) continue;
    perYearCount.set(year, cnt + 1);
    picked.push(rowToPhoto(row));
    if (picked.length >= maxTotal) break;
  }

  return picked;
}

export function getAvailableYears(): string[] {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT DISTINCT substr(taken_at, 1, 4) AS y FROM photos WHERE taken_at IS NOT NULL ORDER BY y DESC"
    )
    .all() as { y: string }[];
  return rows.map((r) => r.y).filter((y) => /^\d{4}$/.test(y));
}

export interface GpsCluster {
  lat: number;
  lng: number;
  count: number;
  coverPhotoId: string;
}

export function getGpsClusters(): GpsCluster[] {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT
        ROUND(lat, 2) AS clat,
        ROUND(lng, 2) AS clng,
        COUNT(*) AS cnt,
        MIN(id) AS cover_id
      FROM photos
      WHERE is_live_companion = 0 AND lat IS NOT NULL AND lng IS NOT NULL
      GROUP BY clat, clng
      ORDER BY cnt DESC
    `)
    .all() as { clat: number; clng: number; cnt: number; cover_id: string }[];

  return rows.map((r) => ({
    lat: Number(r.clat),
    lng: Number(r.clng),
    count: Number(r.cnt),
    coverPhotoId: String(r.cover_id),
  }));
}

export function getPendingAiPhotos(limit = 64): {
  photos: { id: string; name: string }[];
  totalPending: number;
  totalDeferred: number;
  totalIndexed: number;
  totalImages: number;
} {
  const db = getDb();
  const counts = db
    .prepare(`
      SELECT
        COUNT(*) AS total_images,
        COUNT(*) FILTER (WHERE clip_retry_at > unixepoch()) AS total_deferred,
        SUM(CASE WHEN ai_embedding IS NOT NULL AND clip_retry_at IS NULL THEN 1 ELSE 0 END) AS total_indexed,
        SUM(CASE WHEN ai_embedding IS NULL OR clip_retry_at IS NOT NULL THEN 1 ELSE 0 END) AS total_pending
      FROM photos
      WHERE is_live_companion = 0 AND mime_type LIKE 'image/%'
    `)
    .get() as {
    total_images: number;
    total_indexed: number;
    total_pending: number;
    total_deferred: number;
  };

  const photos = db
    .prepare(`
      SELECT id, name
      FROM photos
      WHERE is_live_companion = 0 AND mime_type LIKE 'image/%'
        AND ((ai_embedding IS NULL AND clip_retry_at IS NULL) OR clip_retry_at<=unixepoch())
      ORDER BY taken_at DESC
      LIMIT ?
    `)
    .all(limit) as { id: string; name: string }[];

  return {
    photos,
    totalPending: Number(counts?.total_pending ?? 0),
    totalDeferred: Number(counts.total_deferred),
    totalIndexed: Number(counts?.total_indexed ?? 0),
    totalImages: Number(counts?.total_images ?? 0),
  };
}

export function saveAiEmbeddings(
  model: string,
  items: {
    id: string;
    embedding: number[];
  }[]
): number {
  const db = getDb();
  const stmt = db.prepare(`
    UPDATE photos
    SET ai_embedding = ?, ai_model = ?, ai_objects = ?, ai_caption = ?, clip_retry_at=NULL
    WHERE id = ?
  `);

  let updated = 0;
  db.exec("BEGIN");
  try {
    for (const item of items) {
      if (!Array.isArray(item.embedding) || item.embedding.length === 0) continue;
      const f32 = new Float32Array(item.embedding);
      if (f32.every(n => n === 0)) {
        db.prepare("UPDATE photos SET clip_retry_at=unixepoch()+86400 WHERE id=? AND (ai_embedding IS NULL OR clip_retry_at IS NOT NULL)").run(item.id);
        continue;
      }
      const buf = Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength);
      const tags = model === CLIP_MODEL ? clipTags(f32) : [];
      stmt.run(buf, model, JSON.stringify(tags), tags.join(", ") || null, item.id);
      updated++;
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return updated;
}

export function* iterateEmbeddings(): Generator<{ id: string; embedding: Float32Array }> {
  const rows = getDb()
    .prepare("SELECT id, ai_embedding FROM photos WHERE is_live_companion = 0 AND ai_model = ? AND ai_embedding IS NOT NULL")
    .iterate(CLIP_MODEL);
  for (const row of rows) {
    yield { id: String(row.id), embedding: new Float32Array(new Uint8Array(row.ai_embedding as Uint8Array).buffer) };
  }
}

export function searchByEmbedding(vector: number[], limit = 60): Photo[] {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT * FROM photos WHERE is_live_companion = 0 AND ai_embedding IS NOT NULL AND clip_retry_at IS NULL"
    )
    .all() as Record<string, unknown>[];

  const qNorm = Math.sqrt(vector.reduce((s, v) => s + v * v, 0)) || 1;
  const scored: { score: number; row: Record<string, unknown> }[] = [];

  for (const row of rows) {
    const raw = row.ai_embedding as Uint8Array;
    if (!raw || raw.byteLength !== vector.length * 4) continue;
    const f32 = new Float32Array(
      raw.buffer,
      raw.byteOffset,
      raw.byteLength / 4
    );
    let dot = 0;
    let dNormSq = 0;
    for (let i = 0; i < f32.length; i++) {
      dot += f32[i] * vector[i];
      dNormSq += f32[i] * f32[i];
    }
    const score = dot / (qNorm * (Math.sqrt(dNormSq) || 1));
    scored.push({ score, row });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => rowToPhoto(s.row));
}

export function getPhotoById(id: string): Photo | null {
  const db = getDb();
  const row = db.prepare(`SELECT p.*, g.caption AS gemini_caption, g.objects AS gemini_objects
    FROM photos p LEFT JOIN gemini_jobs g ON g.photo_id=p.id WHERE p.id=?`).get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToPhoto(row) : null;
}

export function upsertPhoto(photo: Omit<Photo, "isFavorite" | "tags" | "aiCaption" | "aiObjects"> & Partial<Pick<Photo, "isFavorite" | "tags" | "aiCaption" | "aiObjects">>): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO photos (
      id, drive_file_id, name, mime_type, folder_id, folder_path,
      size_bytes, width, height, taken_at, created_at,
      camera_make, camera_model, lat, lng, is_favorite, tags, ai_caption, ai_objects, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(drive_file_id) DO UPDATE SET
      name = excluded.name,
      mime_type = excluded.mime_type,
      folder_id = excluded.folder_id,
      folder_path = excluded.folder_path,
      size_bytes = excluded.size_bytes,
      width = excluded.width,
      height = excluded.height,
      taken_at = excluded.taken_at,
      camera_make = COALESCE(excluded.camera_make, photos.camera_make),
      camera_model = COALESCE(excluded.camera_model, photos.camera_model),
      lat = COALESCE(excluded.lat, photos.lat),
      lng = COALESCE(excluded.lng, photos.lng),
      is_demo = excluded.is_demo
  `).run(
    photo.id,
    photo.driveFileId,
    photo.name,
    photo.mimeType,
    photo.folderId,
    photo.folderPath,
    photo.sizeBytes,
    photo.width,
    photo.height,
    photo.takenAt,
    photo.createdAt,
    photo.cameraMake,
    photo.cameraModel,
    photo.lat,
    photo.lng,
    photo.isFavorite ? 1 : 0,
    JSON.stringify(photo.tags ?? []),
    photo.aiCaption ?? null,
    JSON.stringify(photo.aiObjects ?? []),
    photo.isDemo ? 1 : 0
  );
}

export function toggleFavorite(photoId: string): boolean {
  const db = getDb();
  const current = db
    .prepare("SELECT is_favorite FROM photos WHERE id = ?")
    .get(photoId) as { is_favorite: number } | undefined;
  if (!current) return false;
  const next = current.is_favorite === 1 ? 0 : 1;
  db.prepare("UPDATE photos SET is_favorite = ? WHERE id = ?").run(next, photoId);
  return next === 1;
}

export function updatePhotoTags(photoId: string, tags: string[]): void {
  const db = getDb();
  const clean = Array.from(new Set(tags.map((t) => t.trim()).filter(Boolean)));
  db.prepare("UPDATE photos SET tags = ? WHERE id = ?").run(
    JSON.stringify(clean),
    photoId
  );
}

export function getFolders(opts?: {
  year?: string;
  month?: string;
  mediaType?: "all" | "image" | "video";
  search?: string;
  contentIds?: string[];
}): FolderSummary[] {
  const db = getDb();
  const conds: string[] = ["is_live_companion = 0"];
  const params: (string | number)[] = [];

  if (opts?.year) {
    conds.push("(substr(taken_at, 1, 4) = ? OR folder_path LIKE ?)");
    params.push(opts.year, `%/${opts.year}%`);
  }
  if (opts?.month && opts?.year) {
    const mm = opts.month.padStart(2, "0");
    conds.push("(substr(taken_at, 6, 2) = ? OR folder_path LIKE ?)");
    params.push(mm, `%/${opts.year}/${mm}%`);
  }
  if (opts?.mediaType === "image") {
    conds.push("mime_type LIKE 'image/%'");
  } else if (opts?.mediaType === "video") {
    conds.push("mime_type LIKE 'video/%'");
  }
  if (opts?.search && opts.search.trim()) {
    addSearch(opts.search, conds, params, "photos", opts.contentIds);
  }

  const where = `WHERE ${conds.join(" AND ")}`;

  const rows = db
    .prepare(`
      SELECT
        folder_id AS id,
        folder_path AS path,
        COUNT(*) AS photo_count,
        MAX(taken_at) AS latest_taken_at,
        (
          SELECT id FROM photos p2
          WHERE p2.folder_id = photos.folder_id AND p2.is_live_companion = 0
          ORDER BY p2.is_favorite DESC, p2.taken_at DESC
          LIMIT 1
        ) AS cover_photo_id
      FROM photos
      ${where}
      GROUP BY folder_id, folder_path
      ORDER BY folder_path DESC, latest_taken_at DESC
    `)
    .all(...params) as Record<string, unknown>[];

  return rows.map((r) => {
    const folderPath = String(r.path);
    const shortName = folderPath.replace(/^NAS_ZALOHA\//, "") || folderPath;
    return {
      id: String(r.id),
      name: shortName,
      path: folderPath,
      photoCount: Number(r.photo_count),
      coverPhotoId: String(r.cover_photo_id),
      latestTakenAt: String(r.latest_taken_at),
    };
  });
}

export function getAlbums(): Album[] {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT
        a.*,
        COUNT(ap.photo_id) AS photo_count,
        COALESCE(
          a.cover_photo_id,
          (SELECT photo_id FROM album_photos ap2 WHERE ap2.album_id = a.id ORDER BY ap2.added_at DESC LIMIT 1)
        ) AS resolved_cover
      FROM albums a
      LEFT JOIN album_photos ap ON ap.album_id = a.id
      GROUP BY a.id
      ORDER BY a.created_at DESC
    `)
    .all() as Record<string, unknown>[];

  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    description: String(r.description ?? ""),
    coverPhotoId: r.resolved_cover ? String(r.resolved_cover) : null,
    photoCount: Number(r.photo_count ?? 0),
    createdAt: String(r.created_at),
  }));
}

export function createAlbum(name: string, description = ""): Album {
  const db = getDb();
  const id = `alb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const createdAt = new Date().toISOString();
  db.prepare(
    "INSERT INTO albums (id, name, description, created_at) VALUES (?, ?, ?, ?)"
  ).run(id, name.trim(), description.trim(), createdAt);
  return {
    id,
    name: name.trim(),
    description: description.trim(),
    coverPhotoId: null,
    photoCount: 0,
    createdAt,
  };
}

export function addPhotosToAlbum(albumId: string, photoIds: string[]): void {
  const db = getDb();
  const now = new Date().toISOString();
  const stmt = db.prepare(
    "INSERT OR IGNORE INTO album_photos (album_id, photo_id, added_at) VALUES (?, ?, ?)"
  );
  for (const photoId of photoIds) {
    stmt.run(albumId, photoId, now);
  }
}

export function getComments(photoId: string): PhotoComment[] {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT * FROM photo_comments WHERE photo_id = ? ORDER BY created_at ASC"
    )
    .all(photoId) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    photoId: String(r.photo_id),
    author: String(r.author),
    text: String(r.text),
    createdAt: String(r.created_at),
  }));
}

export function addComment(
  photoId: string,
  author: string,
  text: string
): PhotoComment {
  const db = getDb();
  const id = `cmt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const createdAt = new Date().toISOString();
  db.prepare(
    "INSERT INTO photo_comments (id, photo_id, author, text, created_at) VALUES (?, ?, ?, ?, ?)"
  ).run(id, photoId, author.trim() || "Rodina", text.trim(), createdAt);
  return { id, photoId, author: author.trim() || "Rodina", text: text.trim(), createdAt };
}

export function getShareLinks(): ShareLink[] {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT s.*, a.name AS album_name
      FROM share_links s
      LEFT JOIN albums a ON a.id = s.album_id
      ORDER BY s.created_at DESC
    `)
    .all() as Record<string, unknown>[];
  return rows.map((r) => ({
    token: String(r.token),
    albumId: String(r.album_id),
    albumName: r.album_name ? String(r.album_name) : undefined,
    title: String(r.title),
    hasPin: Boolean(r.pin_hash),
    allowOriginals: Boolean(r.allow_originals),
    expiresAt: r.expires_at ? String(r.expires_at) : null,
    createdAt: String(r.created_at),
    views: Number(r.views ?? 0),
  }));
}

export function createShareLink(
  albumId: string,
  title: string,
  pin?: string,
  expiresInDays?: number,
  allowOriginals = false
): ShareLink {
  const db = getDb();
  const token = crypto.randomBytes(16).toString("base64url");
  const createdAt = new Date().toISOString();
  const expiresAt =
    expiresInDays && expiresInDays > 0
      ? new Date(Date.now() + expiresInDays * 86400_000).toISOString()
      : null;
  const pinHash = pin && pin.trim() ? hashPin(pin.trim()) : null;

  db.prepare(
    "INSERT INTO share_links (token, album_id, title, pin_hash, expires_at, created_at, views, allow_originals) VALUES (?, ?, ?, ?, ?, ?, 0, ?)"
  ).run(token, albumId, title.trim(), pinHash, expiresAt, createdAt, Number(allowOriginals));

  return {
    token,
    albumId,
    title: title.trim(),
    hasPin: Boolean(pinHash),
    allowOriginals,
    expiresAt,
    createdAt,
    views: 0,
  };
}

export function verifyShareLink(
  token: string,
  pin?: string
): { valid: boolean; reason?: string; link?: ShareLink } {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT s.*, a.name AS album_name FROM share_links s LEFT JOIN albums a ON a.id = s.album_id WHERE s.token = ?`
    )
    .get(token) as Record<string, unknown> | undefined;
  if (!row) return { valid: false, reason: "Odkaz neexistuje." };

  if (row.expires_at && new Date(String(row.expires_at)) < new Date()) {
    return { valid: false, reason: "Platnost odkazu vypršela." };
  }

  const link: ShareLink = {
    token: String(row.token),
    albumId: String(row.album_id),
    albumName: row.album_name ? String(row.album_name) : undefined,
    title: String(row.title),
    hasPin: Boolean(row.pin_hash),
    allowOriginals: Boolean(row.allow_originals),
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    createdAt: String(row.created_at),
    views: Number(row.views ?? 0),
  };

  if (row.pin_hash) {
    if (!pin || !verifyPinHash(pin.trim(), String(row.pin_hash))) {
      return { valid: false, reason: "PIN_REQUIRED", link };
    }
  }

  db.prepare("UPDATE share_links SET views = views + 1 WHERE token = ?").run(token);
  return { valid: true, link };
}

function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(pin, salt, 32).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

function verifyPinHash(pin: string, stored: string): boolean {
  if (stored.startsWith("scrypt$")) {
    const [, salt, hexHash] = stored.split("$");
    if (!salt || !hexHash) return false;
    const derived = crypto.scryptSync(pin, salt, 32);
    const expected = Buffer.from(hexHash, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }
  return false;
}

export function getValidShareLink(token: string): ShareLink | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT s.*, a.name AS album_name FROM share_links s LEFT JOIN albums a ON a.id = s.album_id WHERE s.token = ?`
    )
    .get(token) as Record<string, unknown> | undefined;
  if (!row) return null;
  if (row.expires_at && new Date(String(row.expires_at)) < new Date()) {
    return null;
  }
  return {
    token: String(row.token),
    albumId: String(row.album_id),
    albumName: row.album_name ? String(row.album_name) : undefined,
    title: String(row.title),
    hasPin: Boolean(row.pin_hash),
    allowOriginals: Boolean(row.allow_originals),
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    createdAt: String(row.created_at),
    views: Number(row.views ?? 0),
  };
}

export function isPhotoInAlbum(albumId: string, photoId: string): boolean {
  const db = getDb();
  const row = db
    .prepare(
      "SELECT 1 FROM album_photos WHERE album_id = ? AND photo_id = ? LIMIT 1"
    )
    .get(albumId, photoId);
  return Boolean(row);
}

function getShareSecret(): string {
  if (process.env.SHARE_COOKIE_SECRET) {
    return process.env.SHARE_COOKIE_SECRET;
  }
  const existing = getSetting("share_cookie_secret");
  if (existing) return existing;
  const generated = crypto.randomBytes(32).toString("hex");
  setSetting("share_cookie_secret", generated);
  return generated;
}

export function signShareCookie(token: string): string {
  return crypto
    .createHmac("sha256", getShareSecret())
    .update(`share:${token}`)
    .digest("hex");
}

export function verifyShareCookie(
  token: string,
  cookieValue: string | undefined
): boolean {
  if (!cookieValue) return false;
  const expected = signShareCookie(token);
  if (cookieValue.length !== expected.length) return false;
  return crypto.timingSafeEqual(
    Buffer.from(cookieValue),
    Buffer.from(expected)
  );
}

export function getGalleryStats(): GalleryStats {
  const db = getDb();
  const counts = db
    .prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN mime_type LIKE 'video/%' THEN 1 ELSE 0 END) AS videos,
        SUM(CASE WHEN is_favorite = 1 THEN 1 ELSE 0 END) AS favorites,
        SUM(CASE WHEN lat IS NOT NULL AND lng IS NOT NULL THEN 1 ELSE 0 END) AS with_gps,
        SUM(size_bytes) AS total_size,
        SUM(CASE WHEN is_demo = 1 THEN 1 ELSE 0 END) AS demo_count
      FROM photos
      WHERE is_live_companion = 0
    `)
    .get() as Record<string, unknown>;

  const folderCount = (
    db.prepare("SELECT COUNT(DISTINCT folder_id) AS c FROM photos").get() as { c: number }
  ).c;
  const albumCount = (
    db.prepare("SELECT COUNT(*) AS c FROM albums").get() as { c: number }
  ).c;

  return {
    totalPhotos: Number(counts.total ?? 0),
    totalVideos: Number(counts.videos ?? 0),
    totalFavorites: Number(counts.favorites ?? 0),
    totalFolders: Number(folderCount ?? 0),
    totalAlbums: Number(albumCount ?? 0),
    totalWithGps: Number(counts.with_gps ?? 0),
    totalSizeBytes: Number(counts.total_size ?? 0),
    driveConfigured: isDriveConfigured(),
    rootFolderId: getRootFolderId(),
    lastSyncAt: getSetting("last_sync_at"),
    demoMode: !isDriveConfigured() || Number(counts.demo_count ?? 0) > 0,
  };
}
