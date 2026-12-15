const HOUR_MS = 60 * 60 * 1000;

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { hasIncrementalBaseline, syncDriveChanges } = await import("./lib/drive");
  const { isDriveConfigured } = await import("./lib/db");

  setInterval(() => {
    // Never starts a full crawl on its own: needs one manual full sync for the baseline
    if (!isDriveConfigured() || !hasIncrementalBaseline()) return;
    syncDriveChanges().catch((err) => {
      console.error("Hourly Drive sync error:", err);
    });
  }, HOUR_MS).unref();
}
