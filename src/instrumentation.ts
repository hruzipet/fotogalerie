const HOUR_MS = 60 * 60 * 1000;

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { hasIncrementalBaseline, syncDriveChanges } = await import("./lib/drive");
  const { isDriveConfigured } = await import("./lib/db");
  if (isDriveConfigured() && process.env.DATA_DIR) {
    const { dailyBackup } = await import("./lib/backup");
    const runBackup = () => dailyBackup().catch(error => console.error("Daily backup failed:", error));
    setTimeout(runBackup, 60000).unref();
    setInterval(runBackup, HOUR_MS).unref();
  }
  if (process.env.GEMINI_ENABLED === "true" || process.env.GEMINI_SETTINGS_KEY) {
    const { processNextPhoto } = await import("./lib/gemini");
    const tick = async () => {
      try {
        await processNextPhoto();
      } catch (error) {
        console.error("Gemini queue error:", error);
      } finally {
        setTimeout(tick, 30000).unref();
      }
    };
    setTimeout(tick, 30000).unref();
  }

  const checkDrive = () => {
    // Never starts a full crawl on its own: needs one manual full sync for the baseline
    if (!isDriveConfigured() || !hasIncrementalBaseline()) return;
    syncDriveChanges().catch((err) => {
      console.error("Automatic Drive sync error:", err);
    });
  };
  setTimeout(checkDrive, 30000).unref();
  setInterval(checkDrive, 10 * 60 * 1000).unref();
}
