const { randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const FILE_EXTENSIONS = {
  PDF: "pdf",
  DOCX: "docx"
};
const STORAGE_KEY_PATTERN = /^[0-9a-f-]{36}\.(pdf|docx)$/i;

function createLocalResumeStorage({ rootDir } = {}) {
  const backendRoot = path.resolve(__dirname, "../../..");
  const resolvedRoot = rootDir
    ? path.resolve(rootDir)
    : path.resolve(
      backendRoot,
      process.env.RESUME_STORAGE_DIR || "private-storage/resumes"
    );

  function resolveStoragePath(storageKey) {
    if (typeof storageKey !== "string" || !STORAGE_KEY_PATTERN.test(storageKey)) {
      throw new Error("Invalid resume storage key");
    }

    return path.join(resolvedRoot, storageKey);
  }

  return {
    async save(buffer, fileType) {
      const extension = FILE_EXTENSIONS[fileType];
      if (!extension) {
        throw new Error("Unsupported resume file type");
      }

      await fs.mkdir(resolvedRoot, { recursive: true, mode: 0o700 });
      const storagePath = `${randomUUID()}.${extension}`;
      await fs.writeFile(resolveStoragePath(storagePath), buffer, {
        flag: "wx",
        mode: 0o600
      });

      return storagePath;
    },

    read(storagePath) {
      return fs.readFile(resolveStoragePath(storagePath));
    },

    remove(storagePath) {
      return fs.unlink(resolveStoragePath(storagePath));
    }
  };
}

module.exports = createLocalResumeStorage;
