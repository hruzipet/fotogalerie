import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { getDataDir, getDb } from "./db";

export async function dailyBackup() {
  const dir = join(getDataDir(), "backups");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const name = `gallery-${new Date().toISOString().slice(0, 10)}.db`;
  const files = await readdir(dir);
  if (files.includes(name)) return;
  const temp = join(dir, "gallery.partial");
  await backup(getDb(), temp, { rate: 256 });
  const snapshot = new DatabaseSync(temp);
  try {
    snapshot.exec("PRAGMA journal_mode=DELETE");
    if (snapshot.prepare("PRAGMA quick_check").get()?.quick_check !== "ok") {
      throw new Error("Gallery backup integrity check failed");
    }
  } finally {
    snapshot.close();
  }
  await rename(temp, join(dir, name));
  for (const old of files.filter(f => /^gallery-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -2)) {
    await rm(join(dir, old));
  }
}
