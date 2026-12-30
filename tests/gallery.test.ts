import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { randomBytes } from "node:crypto";
import JSZip from "jszip";
import sharp from "sharp";
import {
  addPhotosToAlbum, createAlbum, createShareLink, getDb, getFolders, getPhotoById,
  getPendingAiPhotos, queryPhotos, retagPhotos, saveAiEmbeddings, setSetting, updatePhotoTags, upsertPhoto,
} from "../src/lib/db";
import concepts from "../src/lib/clip-concepts.json";
import { freeText } from "../src/lib/search";
import { rankPhotos } from "../src/lib/semantic";
import { getDriveThumbnail, hasIncrementalBaseline, syncDriveChanges } from "../src/lib/drive";
import { geminiStatus, processNextPhoto } from "../src/lib/gemini";
import { buildZipResponse, servePhotoFile } from "../src/lib/media";
import { NextRequest } from "next/server";
import { GET as listPhotos } from "../src/app/api/photos/route";
import { POST as openShare } from "../src/app/api/share/[token]/route";
import { POST as downloadShare } from "../src/app/api/share/[token]/download-zip/route";
import { POST as configure } from "../src/app/api/ai/settings/route";
import { readGeminiConfig } from "../src/lib/gemini-settings";

const dir = mkdtempSync(join(tmpdir(), "gallery-test-"));
Object.assign(process.env, {
  DATA_DIR: dir, GOOGLE_CLIENT_ID: "test", GOOGLE_CLIENT_SECRET: "test",
  GOOGLE_REFRESH_TOKEN: "test", GEMINI_ENABLED: "false", GEMINI_EXCLUDE_FOLDERS: "",
  GEMINI_API_KEY: "test", GEMINI_MODEL: "gemini-test",
});
after(() => {
  getDb().close();
  rmSync(dir, { recursive: true });
});

test("incremental import, private local search and revision-aware pilot", async t => {
  setSetting("drive_changes_root", "root");
  setSetting("drive_changes_token", "start");
  const file = { id: "one", name: "Řeka.jpg", mimeType: "image/jpeg", parents: ["root"], md5Checksum: "first" };
  const image = await sharp({ create: { width: 20, height: 20, channels: 3, background: "red" } })
    .jpeg().withMetadata().toBuffer();
  let requests = 0;
  let externalSearches = 0;
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    if (url.includes("oauth2")) return Response.json({ access_token: "test", expires_in: 3600 });
    if (url.includes("/changes?")) return Response.json({ changes: [{ file }], newStartPageToken: "next" });
    if (url.includes("nominatim")) externalSearches++;
    if (url.includes("thumbnailLink")) return Response.json({ thumbnailLink: "https://example.invalid/image" });
    if (url.includes("example.invalid")) return new Response(new Uint8Array(image));
    if (url.includes(":generateContent")) {
      requests++;
      const body = JSON.parse(String(options.body));
      const jpeg = Buffer.from(body.contents[0].parts[1].inlineData.data, "base64");
      assert.equal((await sharp(jpeg).metadata()).exif, undefined);
      const text = JSON.stringify({ caption: "Děti u vody", tags: ["pláž"] });
      return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
    }
    throw new Error("Unexpected network request");
  });
  await syncDriveChanges("root");
  await processNextPhoto();
  assert.equal(requests, 0);
  assert.equal(geminiStatus().pending, 1);
  assert.equal(saveAiEmbeddings("clip", [{ id: "drv_one", embedding: Array(512).fill(0) }]), 0);
  assert.equal(getPendingAiPhotos().totalIndexed, 0);
  assert.equal(getPendingAiPhotos().photos.length, 0);
  assert.equal(getPendingAiPhotos().totalDeferred, 1);
  updatePhotoTags("drv_one", ["Příroda"]);
  assert.equal(queryPhotos({ search: "priroda REKA" }).length, 1);
  await listPhotos(new NextRequest("https://example.invalid/api/photos?q=notfound"));
  assert.equal(externalSearches, 0);
  process.env.GEMINI_ENABLED = "true";
  await processNextPhoto();
  assert.equal(geminiStatus().completed, 1);
  assert.equal(getFolders({ search: "deti priroda" }).length, 1);
  assert.equal(queryPhotos({ search: "plaz" }).length, 1);
  await syncDriveChanges("root");
  await processNextPhoto();
  assert.equal(requests, 1);
  file.md5Checksum = "second";
  await syncDriveChanges("root");
  assert.equal(queryPhotos({ search: "plaz" }).length, 0);
  assert.deepEqual(getPhotoById("drv_one")?.tags, ["Příroda"]);
  setSetting("gemini_requests", "100");
  await processNextPhoto();
  assert.equal(requests, 1);
});

test("Gemini settings verify model access, never return the key and require explicit enabling", async t => {
  process.env.GEMINI_SETTINGS_KEY = randomBytes(32).toString("hex");
  const admin = randomBytes(24).toString("hex");
  process.env.GEMINI_ADMIN_CODE = admin;
  const key = randomBytes(28).toString("hex");
  const model = "gemini-test-vision";
  setSetting("gemini_requests", "0");
  const send = (action: string, fields = {}, code = admin) => configure(new NextRequest("https://example.invalid/api/ai/settings", {
    method: "POST", headers: { "Content-Type": "application/json", "X-Gallery-Admin": code },
    body: JSON.stringify({ action, model, ...fields }),
  }));
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: string, opts: RequestInit) => {
    calls++;
    assert.equal(opts.body, undefined);
    assert.equal(new Headers(opts.headers).get("x-goog-api-key"), key);
    if (url.endsWith("gemini-invalid")) return new Response(null, { status: 404 });
    assert.equal(url, `https://generativelanguage.googleapis.com/v1beta/models/${model}`);
    return Response.json({ supportedGenerationMethods: ["generateContent"] });
  });
  assert.equal((await send("save", { key }, "bad")).status, 403);
  assert.equal((await send("save", { key, model: "gemini-../broken" })).status, 400);
  assert.equal(calls, 0);
  const saved = await send("save", { key, model: `models/${model}` });
  assert.equal(saved.status, 200);
  assert.ok(!(await saved.text()).includes(key));
  assert.ok(!JSON.stringify(getDb().prepare("SELECT value FROM settings").all()).includes(key));
  assert.deepEqual(readGeminiConfig(), { key, model, enabled: false });
  await processNextPhoto();
  assert.equal(calls, 1);
  assert.equal((await send("save", { key: "", model: "gemini-invalid" })).status, 422);
  assert.equal((await send("enable", { model: "gemini-other" })).status, 409);
  assert.equal((await send("enable")).status, 200);
  assert.equal(geminiStatus().enabled, true);
  assert.equal((await send("pause")).status, 200);
  assert.equal(geminiStatus().enabled, false);
  assert.equal((await send("remove")).status, 200);
  assert.equal(geminiStatus().hasKey, false);
  assert.equal((await send("enable")).status, 409);
});

test("missing Drive preview is rebuilt from the JPEG and cached without EXIF", async t => {
  const original = await sharp({ create: { width: 800, height: 400, channels: 3, background: "blue" } })
    .jpeg().withMetadata().toBuffer();
  let downloads = 0;
  const template = getPhotoById("drv_one");
  assert.ok(template);
  upsertPhoto({ ...template, id: "preview", driveFileId: "preview", sizeBytes: original.length });
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.includes("thumbnailLink")) return Response.json({ thumbnailLink: "https://example.invalid/preview" });
    if (url.includes("example.invalid/preview")) return new Response(null, { status: 403 });
    if (url.includes("alt=media")) {
      downloads++;
      return new Response(new Uint8Array(original), { headers: { "Content-Type": "image/jpeg" } });
    }
    throw new Error("Unexpected network request");
  });
  const thumb = await getDriveThumbnail("preview");
  assert.ok(thumb);
  const meta = await sharp(thumb.buffer).metadata();
  assert.deepEqual([meta.width, meta.height, meta.exif], [480, 240, undefined]);
  assert.deepEqual(await getDriveThumbnail("preview"), thumb);
  assert.equal(downloads, 1);
});

test("timeline jumps continue across months and years without changing exact filters", async () => {
  const template = getPhotoById("drv_one");
  assert.ok(template);
  for (const period of ["2024-12", "2025-01", "2025-02"]) {
    upsertPhoto({ ...template, id: period, driveFileId: period, folderId: "dates", takenAt: `${period}-15T12:00:00Z` });
  }
  async function list(query: string) {
    const response = await listPhotos(new NextRequest(`https://example.invalid/api/photos?folderId=dates&meta=0&${query}`));
    const data = await response.json();
    return [data.totalCount, ...data.photos.map((p: { id: string }) => p.id)];
  }
  assert.deepEqual(await list("startMonth=2025-01&limit=1"), [2, "2025-01"]);
  assert.deepEqual(await list("startMonth=2025-01&limit=1&offset=1"), [2, "2024-12"]);
  assert.deepEqual(await list("startMonth=2025-01&sort=oldest"), [2, "2025-01", "2025-02"]);
  assert.deepEqual(await list("year=2025&month=01"), [1, "2025-01"]);
});

test("search matches whole word starts, Czech inflections and capture dates", () => {
  const template = getPhotoById("drv_one");
  assert.ok(template);
  const add = (id: string, name: string, takenAt: string, tags: string[]) => upsertPhoto({
    ...template, id, driveFileId: id, name, takenAt, tags, folderId: "words", folderPath: "Olesnice",
    cameraModel: null,
  });
  add("s1", "IMG_2024.jpg", "2025-07-10T12:00:00Z", ["pes", "pláž"]);
  add("s2", "vylet.jpg", "2024-12-01T12:00:00Z", ["les"]);
  const find = (search: string) => queryPhotos({ folderId: "words", search }).map(p => p.id).sort();
  assert.deepEqual(find("les"), ["s2"]);
  assert.deepEqual(find("psi na pláži"), ["s1"]);
  assert.deepEqual(find("2024"), ["s2"]);
  assert.deepEqual(find("červenec 2025"), ["s1"]);
  assert.deepEqual(find("img_2024"), ["s1"]);
  assert.deepEqual(find("oles"), ["s1", "s2"]);
  assert.deepEqual(find("2"), []);
  assert.deepEqual(find("?!"), []);
});

test("content search only handles words that names, tags and dates cannot answer", () => {
  assert.equal(freeText("dum 2024"), "dům");
  assert.equal(freeText("cervene auto"), "červené auto");
  assert.equal(freeText("psi na pláži"), undefined);
  assert.equal(freeText("IMG_2024"), undefined);
  const vector = (x: number, y: number) => {
    const v = new Float32Array(512);
    v.set([x, y]);
    return v;
  };
  const photos = [["best", 0.31], ["close", 0.29], ["weak", 0.262]]
    .map(([id, score]) => ({ id: String(id), embedding: vector(Number(score), 0) }));
  assert.deepEqual(rankPhotos(vector(1, 0), [vector(0, 1)], photos), ["best", "close"]);
  assert.deepEqual(rankPhotos(vector(1, 0), [vector(0, 1)], photos.slice(2)), []);
  assert.deepEqual(queryPhotos({ folderId: "words", search: "dum 2024", contentIds: ["s1", "s2"] }).map(p => p.id), ["s2"]);
});

test("automatic tags come from the embedding, including already indexed photos", () => {
  const { tags, vectors } = concepts;
  const all = new Float32Array(new Uint8Array(Buffer.from(vectors, "base64")).buffer);
  const embedding = Array.from(all.subarray(tags.indexOf("pes") * 512, (tags.indexOf("pes") + 1) * 512));
  const template = getPhotoById("drv_one");
  assert.ok(template);
  upsertPhoto({ ...template, id: "dog", driveFileId: "dog", isDemo: false });
  saveAiEmbeddings("clip-ViT-B-32", [{ id: "dog", embedding }]);
  assert.deepEqual(getPhotoById("dog")?.aiObjects, ["pes"]);
  getDb().exec(`UPDATE photos SET ai_objects='["kůň"]' WHERE id='dog';
    DELETE FROM settings WHERE key='clip_tags_version'`);
  retagPhotos(getDb());
  assert.deepEqual(getPhotoById("dog")?.aiObjects, ["pes"]);
});

test("a map marker opens exactly the photos it counts and no location is dropped", async () => {
  const template = getPhotoById("drv_one");
  assert.ok(template);
  for (let i = 0; i < 401; i++) {
    upsertPhoto({ ...template, id: `spot${i}`, driveFileId: `spot${i}`, lat: 10 + i / 100, lng: 20 });
  }
  const response = await listPhotos(new NextRequest("https://example.invalid/api/photos?hasGps=1&lat=10.01&lng=20&meta=0"));
  const data = await response.json();
  assert.deepEqual(data.photos.map((p: { id: string }) => p.id), ["spot1"]);
  assert.ok(data.clusters.length >= 401);
});

test("the viewer preview is resized while downloads stay original", async t => {
  const template = getPhotoById("drv_one");
  assert.ok(template);
  const photo = { ...template, id: "big", driveFileId: "big", isDemo: false, mimeType: "image/jpeg", name: "big.jpg" };
  const fetched: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.includes("oauth2")) return Response.json({ access_token: "test", expires_in: 3600 });
    if (url.includes("thumbnailLink")) return Response.json({ thumbnailLink: "https://example.invalid/t=s220" });
    fetched.push(url.includes("alt=media") ? "original" : url.slice(url.lastIndexOf("=") + 1));
    return new Response(url.includes("alt=media") ? "original" : "resized");
  });
  assert.equal(await (await servePhotoFile(photo, false, null, true)).text(), "resized");
  assert.equal(await (await servePhotoFile(photo, true, null, true)).text(), "original");
  assert.equal(await (await servePhotoFile(photo, false)).text(), "original");
  assert.deepEqual(fetched, ["s2048", "original", "original"]);
});

test("ZIP keeps all 101 files, including duplicate names", async () => {
  const photo = getPhotoById("drv_one");
  assert.ok(photo);
  const files = Array.from({ length: 101 }, (_, i) => ({
    ...photo, isDemo: true, name: `${Math.max(i, 1)}.jpg`,
  }));
  const response = await buildZipResponse(files, "demo.zip");
  const archive = await JSZip.loadAsync(await response.arrayBuffer(), { checkCRC32: true });
  assert.equal(Object.keys(archive.files).length, 101);
  assert.ok(archive.file("1 (2).svg"));
});

test("Drive pairs Live Photos across separate syncs without duplicating the video", async t => {
  setSetting("drive_root_folder_id", "root");
  setSetting("drive_changes_root", "root");
  setSetting("drive_changes_token", "start");
  const image = {
    id: "heic", name: "IMG_1234.HEIC", mimeType: "image/heic", parents: ["month"],
    createdTime: "2026-12-25T14:00:00Z", size: "2500000", md5Checksum: "abc",
  };
  const mov = { ...image, id: "motion", name: "IMG_1234.MOV", mimeType: "video/quicktime" };
  const archived = { ...image, imageMediaMetadata: { time: "2022:08:15 12:00:00" } };
  let changes = [{ file: archived }, { file: { ...image, id: "other", parents: ["root"] } }];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.includes("oauth2")) return Response.json({ access_token: "test", expires_in: 3600 });
    if (url.includes("/changes?")) return Response.json({ changes, newStartPageToken: "next" });
    if (url.includes("/files/month?")) return Response.json({ name: "07", parents: ["phone"] });
    if (url.includes("/files/phone?")) return Response.json({ name: "2022", parents: ["root"] });
    throw new Error("Unexpected URL");
  });
  await syncDriveChanges();
  assert.equal(queryPhotos({ folderId: "month" }).length, 1);
  changes = [{ file: mov }, { file: { ...mov, id: "clip", name: "IMG_1235.MOV" } }];
  await syncDriveChanges();
  await syncDriveChanges();
  assert.equal(hasIncrementalBaseline(), true);
  assert.deepEqual(queryPhotos({ folderId: "month" }).map(p => p.id).sort(), ["drv_clip", "drv_heic"]);
  assert.equal(getPhotoById("drv_heic")?.liveVideoId, "drv_motion");
  assert.equal(getPhotoById("drv_clip")?.takenAt, "2022-07");
  assert.equal(getPhotoById("drv_clip")?.createdAt, mov.createdTime);
  assert.equal(getPhotoById("drv_heic")?.takenAt.slice(0, 7), "2022-08");
  assert.equal(getPhotoById("drv_other")?.takenAt, image.createdTime);
  changes = [{ file: { ...mov, name: "unrelated.MOV" } }];
  await syncDriveChanges();
  assert.equal(getPhotoById("drv_heic")?.liveVideoId, null);
  assert.equal(queryPhotos({ folderId: "month", mediaType: "video" }).length, 2);
  changes = [{ file: mov }, { file: { ...archived, id: "duplicate", name: "IMG_1234.JPG" } }];
  await syncDriveChanges();
  assert.equal(queryPhotos({ folderId: "month", mediaType: "video" }).length, 2);
  setSetting("drive_changes_root", "wrong");
  assert.equal(hasIncrementalBaseline(), false);
});

test("preview links omit private fields and disallow ZIP", async () => {
  const album = createAlbum("Demo");
  addPhotosToAlbum(album.id, ["drv_one"]);
  const { token } = createShareLink(album.id, "Demo");
  const request = new NextRequest("https://example.invalid", { method: "POST", body: "{}" });
  const ctx = { params: Promise.resolve({ token }) };
  const data = await (await openShare(request, ctx)).json();
  assert.equal(data.photos.length, 1);
  assert.equal(data.photos[0].driveFileId, undefined);
  assert.equal(data.photos[0].lat, null);
  assert.deepEqual(data.photos[0].tags, []);
  assert.equal((await downloadShare(request, ctx)).status, 403);
});
