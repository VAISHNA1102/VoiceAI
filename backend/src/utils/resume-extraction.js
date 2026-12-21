const mammoth = require("mammoth");
const { PDFParse } = require("pdf-parse");
const yauzl = require("yauzl");
const createResumeError = require("./resume-error");

const MAX_DOCX_ENTRIES = 1000;
const MAX_DOCX_UNCOMPRESSED_SIZE = 25 * 1024 * 1024;
const DOCX_REQUIRED_ENTRIES = ["[Content_Types].xml", "word/document.xml"];

function contentMismatch() {
  return createResumeError(
    415,
    "RESUME_CONTENT_MISMATCH",
    "File contents do not match the declared resume type"
  );
}

function extractionFailed() {
  return createResumeError(
    422,
    "RESUME_EXTRACTION_FAILED",
    "The resume is malformed, encrypted, or could not be read"
  );
}

function normalizeText(text) {
  const normalized = String(text || "")
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .trim();

  if (!normalized) {
    throw createResumeError(
      422,
      "RESUME_EMPTY_TEXT",
      "The resume contains no extractable text"
    );
  }

  return normalized;
}

function validateDocxArchive(buffer) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(
      buffer,
      { lazyEntries: true, validateEntrySizes: true, strictFileNames: true },
      (error, zipFile) => {
        if (error) {
          return reject(contentMismatch());
        }

        const entries = new Set();
        let entryCount = 0;
        let uncompressedSize = 0;
        let actualUncompressedSize = 0;
        let finished = false;

        const fail = (resumeError) => {
          if (finished) {
            return;
          }

          finished = true;
          zipFile.close();
          reject(resumeError);
        };

        zipFile.on("error", () => fail(contentMismatch()));
        zipFile.on("entry", (entry) => {
          entryCount += 1;
          uncompressedSize += entry.uncompressedSize;

          if (entryCount > MAX_DOCX_ENTRIES
              || uncompressedSize > MAX_DOCX_UNCOMPRESSED_SIZE) {
            return fail(createResumeError(
              413,
              "RESUME_ARCHIVE_TOO_LARGE",
              "The DOCX document expands beyond the supported size"
            ));
          }

          entries.add(entry.fileName);
          if (entry.fileName.endsWith("/")) {
            return zipFile.readEntry();
          }

          zipFile.openReadStream(entry, (streamError, stream) => {
            if (streamError) {
              return fail(contentMismatch());
            }

            let actualEntrySize = 0;
            stream.on("data", (chunk) => {
              actualEntrySize += chunk.length;
              actualUncompressedSize += chunk.length;
              if (actualEntrySize > MAX_DOCX_UNCOMPRESSED_SIZE
                  || actualUncompressedSize > MAX_DOCX_UNCOMPRESSED_SIZE) {
                stream.destroy();
                return fail(createResumeError(
                  413,
                  "RESUME_ARCHIVE_TOO_LARGE",
                  "The DOCX document expands beyond the supported size"
                ));
              }
            });
            stream.on("error", () => fail(contentMismatch()));
            stream.on("end", () => {
              if (finished) {
                return;
              }

              if (actualEntrySize !== entry.uncompressedSize) {
                return fail(contentMismatch());
              }

              zipFile.readEntry();
            });
          });
        });
        zipFile.on("end", () => {
          if (finished) {
            return;
          }

          finished = true;
          if (DOCX_REQUIRED_ENTRIES.every((name) => entries.has(name))) {
            return resolve();
          }

          return reject(contentMismatch());
        });

        zipFile.readEntry();
      }
    );
  });
}

async function extractPdfText(buffer) {
  const header = buffer.subarray(0, Math.min(buffer.length, 1024)).toString("latin1");
  if (!header.includes("%PDF-")) {
    throw contentMismatch();
  }

  const parser = new PDFParse({ data: buffer });
  let text;

  try {
    const result = await parser.getText();
    text = result.text;
  } catch (error) {
    if (error.name === "PasswordException") {
      throw createResumeError(
        422,
        "RESUME_ENCRYPTED",
        "Password-protected resumes are not supported"
      );
    }

    throw extractionFailed();
  } finally {
    await parser.destroy();
  }

  return normalizeText(text);
}

async function extractDocxText(buffer) {
  if (buffer.length < 4
      || buffer[0] !== 0x50
      || buffer[1] !== 0x4b
      || buffer[2] !== 0x03
      || buffer[3] !== 0x04) {
    throw contentMismatch();
  }

  await validateDocxArchive(buffer);

  try {
    const result = await mammoth.extractRawText({ buffer });
    return normalizeText(result.value);
  } catch {
    throw extractionFailed();
  }
}

async function extractResumeText(buffer, fileType) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw createResumeError(
      422,
      "RESUME_EMPTY_FILE",
      "The uploaded resume is empty"
    );
  }

  if (fileType === "PDF") {
    return extractPdfText(buffer);
  }

  if (fileType === "DOCX") {
    return extractDocxText(buffer);
  }

  throw createResumeError(
    415,
    "RESUME_UNSUPPORTED_TYPE",
    "Only PDF and DOCX resumes are supported"
  );
}

module.exports = { extractResumeText };
