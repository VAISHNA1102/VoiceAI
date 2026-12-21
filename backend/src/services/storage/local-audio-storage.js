const { randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const FILE_EXTENSIONS = new Set(["mp3", "wav", "m4a", "webm"]);
const STORAGE_KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(mp3|wav|m4a|webm)$/i;

function createLocalAudioStorage({ rootDir } = {}) {
  const backendRoot = path.resolve(__dirname, "../../..");
  const resolvedRoot = rootDir
    ? path.resolve(rootDir)
    : path.resolve(
      backendRoot,
      process.env.AUDIO_NOTE_STORAGE_DIR || "private-storage/audio-notes"
    );
  const publicRoot = path.resolve(backendRoot, "public");
  if (resolvedRoot === publicRoot
      || resolvedRoot.startsWith(`${publicRoot}${path.sep}`)) {
    throw new Error("Audio note storage must be outside the public directory");
  }

  function resolveStorageKey(storageKey) {
    if (typeof storageKey !== "string" || !STORAGE_KEY_PATTERN.test(storageKey)) {
      throw new Error("Invalid audio storage key");
    }

    return path.join(resolvedRoot, storageKey);
  }

  return {
    async save(buffer, extension) {
      if (!FILE_EXTENSIONS.has(extension)) {
        throw new Error("Unsupported audio file type");
      }

      await fs.mkdir(resolvedRoot, { recursive: true, mode: 0o700 });
      const storageKey = `${randomUUID()}.${extension}`;
      await fs.writeFile(resolveStorageKey(storageKey), buffer, {
        flag: "wx",
        mode: 0o600
      });

      return storageKey;
    },

    read(storageKey) {
      return fs.readFile(resolveStorageKey(storageKey));
    },

    remove(storageKey) {
      return fs.unlink(resolveStorageKey(storageKey));
    }
  };
}

module.exports = createLocalAudioStorage;
