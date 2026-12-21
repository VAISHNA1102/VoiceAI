const DEFAULT_SYNC_INTERVAL_MS = 15 * 60 * 1000;

function getSyncInterval(environment = process.env) {
  const configured = Number(environment.DRIVE_FOLDER_SYNC_INTERVAL_MS);
  return Number.isInteger(configured) && configured >= 60_000
    ? configured
    : DEFAULT_SYNC_INTERVAL_MS;
}

function startDriveFolderSyncScheduler({
  syncService,
  intervalMs = DEFAULT_SYNC_INTERVAL_MS,
  setIntervalImpl = setInterval,
  clearIntervalImpl = clearInterval,
  logger = console
}) {
  if (!syncService || typeof syncService.syncAllConnections !== "function") {
    throw new TypeError("A Drive folder sync service is required");
  }
  if (!Number.isInteger(intervalMs) || intervalMs < 60_000) {
    throw new RangeError("Drive folder sync interval must be at least one minute");
  }

  const timer = setIntervalImpl(() => {
    Promise.resolve()
      .then(() => syncService.syncAllConnections())
      .catch((error) => {
        logger.error(
          "Scheduled Drive folder sync failed:",
          error.code || error.name || "UNKNOWN_ERROR"
        );
      });
  }, intervalMs);
  if (typeof timer?.unref === "function") {
    timer.unref();
  }
  return () => clearIntervalImpl(timer);
}

module.exports = {
  DEFAULT_SYNC_INTERVAL_MS,
  getSyncInterval,
  startDriveFolderSyncScheduler
};
