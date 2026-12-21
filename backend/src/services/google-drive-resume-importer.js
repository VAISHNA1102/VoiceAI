const yauzl = require("yauzl");
const createResumeError = require("../utils/resume-error");
const { MAX_RESUME_SIZE } = require("../middleware/resume-upload");

const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 15000;
const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function createImportError(statusCode, code, message) {
  return createResumeError(statusCode, code, message);
}

function parseGoogleDriveUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw createImportError(
      400,
      "DRIVE_IMPORT_INVALID_LINK",
      "Enter a valid Google Drive file link."
    );
  }

  if (
    url.protocol !== "https:"
    || url.username
    || url.password
    || (url.port && url.port !== "443")
  ) {
    throw createImportError(
      400,
      "DRIVE_IMPORT_INVALID_LINK",
      "Enter a valid Google Drive file link."
    );
  }

  const fileIdPattern = "[A-Za-z0-9_-]{10,200}";
  let match;
  let kind;

  if (url.hostname === "drive.google.com") {
    match = url.pathname.match(
      new RegExp(`^/(?:drive/u/\\d+/)?file/d/(${fileIdPattern})(?:/(?:view|edit))?/?$`)
    );
    if (!match && ["/open", "/uc"].includes(url.pathname)) {
      const id = url.searchParams.get("id");
      if (id && new RegExp(`^${fileIdPattern}$`).test(id)) {
        match = [url.pathname, id];
      }
    }
    kind = "drive";
  } else if (url.hostname === "docs.google.com") {
    match = url.pathname.match(
      new RegExp(`^/document/(?:u/\\d+/)?d/(${fileIdPattern})(?:/(?:edit|export))?/?$`)
    );
    kind = "document";
  }

  if (!match) {
    throw createImportError(
      400,
      "DRIVE_IMPORT_INVALID_LINK",
      "Use a Google Drive file or Google Docs document link with anyone-with-the-link viewer access."
    );
  }

  const resourceKey = url.searchParams.get("resourcekey");
  if (resourceKey && !/^[A-Za-z0-9_-]{1,256}$/.test(resourceKey)) {
    throw createImportError(
      400,
      "DRIVE_IMPORT_INVALID_LINK",
      "Enter a valid Google Drive file link."
    );
  }

  return {
    fileId: match[1],
    kind,
    ...(resourceKey ? { resourceKey } : {}),
  };
}

function isAllowedGoogleDownloadUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  const hostname = url.hostname.toLowerCase();
  return url.protocol === "https:"
    && !url.username
    && !url.password
    && (!url.port || url.port === "443")
    && (
      hostname === "drive.google.com"
      || hostname === "docs.google.com"
      || hostname === "drive.usercontent.google.com"
      || hostname.endsWith(".googleusercontent.com")
    );
}

async function fetchGoogleFile(url, { fetchImpl, signal }) {
  let currentUrl = url;
  const visited = new Set();

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    if (!isAllowedGoogleDownloadUrl(currentUrl) || visited.has(currentUrl)) {
      throw createImportError(
        502,
        "DRIVE_IMPORT_UNAVAILABLE",
        "Google Drive could not provide this resume. Check the link and try again."
      );
    }
    visited.add(currentUrl);

    let response;
    try {
      response = await fetchImpl(currentUrl, {
        method: "GET",
        redirect: "manual",
        signal,
        headers: {
          accept: `application/pdf, ${DOCX_MIME_TYPE}, application/octet-stream, */*`,
        },
      });
    } catch (error) {
      if (
        signal.aborted
        || error?.name === "TimeoutError"
        || error?.name === "AbortError"
      ) {
        throw createImportError(
          504,
          "DRIVE_IMPORT_TIMEOUT",
          "Google Drive took too long to provide the resume. Try again."
        );
      }
      throw createImportError(
        502,
        "DRIVE_IMPORT_UNAVAILABLE",
        "Google Drive could not provide this resume. Check the link and try again."
      );
    }

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (redirects === MAX_REDIRECTS) {
        throw createImportError(
          502,
          "DRIVE_IMPORT_UNAVAILABLE",
          "Google Drive returned too many redirects."
        );
      }
      const location = response.headers.get("location");
      if (!location) {
        throw createImportError(
          502,
          "DRIVE_IMPORT_UNAVAILABLE",
          "Google Drive could not provide this resume."
        );
      }
      if (response.body) {
        await response.body.cancel().catch(() => {});
      }
      try {
        currentUrl = new URL(location, currentUrl).toString();
      } catch {
        throw createImportError(
          502,
          "DRIVE_IMPORT_UNAVAILABLE",
          "Google Drive returned an invalid download response."
        );
      }
      continue;
    }

    if (response.status === 403 || response.status === 404) {
      throw createImportError(
        422,
        "DRIVE_IMPORT_ACCESS_DENIED",
        "The Drive file is unavailable. Set access to anyone with the link can view, then try again."
      );
    }
    if (!response.ok) {
      throw createImportError(
        response.status === 429 ? 503 : 502,
        response.status === 429 ? "DRIVE_IMPORT_RATE_LIMITED" : "DRIVE_IMPORT_UNAVAILABLE",
        response.status === 429
          ? "Google Drive is temporarily rate limited. Try again later."
          : "Google Drive could not provide this resume. Try again."
      );
    }

    const declaredLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_RESUME_SIZE) {
      throw createImportError(
        413,
        "DRIVE_IMPORT_TOO_LARGE",
        "Resume must be 5 MB or smaller."
      );
    }

    const chunks = [];
    let size = 0;
    try {
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > MAX_RESUME_SIZE) {
          await response.body.cancel().catch(() => {});
          throw createImportError(
            413,
            "DRIVE_IMPORT_TOO_LARGE",
            "Resume must be 5 MB or smaller."
          );
        }
        chunks.push(chunk);
      }
    } catch (error) {
      if (error.statusCode) {
        throw error;
      }
      if (signal.aborted || error?.name === "AbortError") {
        throw createImportError(
          504,
          "DRIVE_IMPORT_TIMEOUT",
          "Google Drive took too long to provide the resume. Try again."
        );
      }
      throw createImportError(
        502,
        "DRIVE_IMPORT_UNAVAILABLE",
        "Google Drive could not provide this resume. Try again."
      );
    }

    return {
      buffer: Buffer.concat(chunks, size),
      contentDisposition: response.headers.get("content-disposition") || "",
    };
  }

  throw createImportError(
    502,
    "DRIVE_IMPORT_UNAVAILABLE",
    "Google Drive could not provide this resume."
  );
}

function hasDocxContents(buffer) {
  return new Promise((resolve) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, zipFile) => {
      if (error || !zipFile) {
        resolve(false);
        return;
      }

      let hasContentTypes = false;
      let hasDocument = false;
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        zipFile.close();
        resolve(result);
      };

      zipFile.on("error", () => finish(false));
      zipFile.on("end", () => finish(hasContentTypes && hasDocument));
      zipFile.on("entry", (entry) => {
        if (entry.fileName === "[Content_Types].xml") hasContentTypes = true;
        if (entry.fileName === "word/document.xml") hasDocument = true;
        if (hasContentTypes && hasDocument) {
          finish(true);
          return;
        }
        zipFile.readEntry();
      });
      zipFile.readEntry();
    });
  });
}

function getFilename(contentDisposition, extension) {
  function safeFilename(value) {
    const filename = value.split(/[\\/]/).pop().trim();
    return filename.length <= 255
      && filename.toLowerCase().endsWith(`.${extension}`)
      && !/[\u0000-\u001f\u007f]/.test(filename)
      ? filename
      : null;
  }

  const encoded = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (encoded) {
    try {
      const filename = safeFilename(
        decodeURIComponent(encoded[1].trim().replace(/^"|"$/g, ""))
      );
      if (filename) return filename;
    } catch {
      // Use a safe fallback for malformed provider filenames.
    }
  }

  const basic = contentDisposition.match(/filename="?([^";]+)"?/i);
  if (basic) {
    const filename = safeFilename(basic[1]);
    if (filename) {
      return filename;
    }
  }

  return `resume.${extension}`;
}

function createGoogleDriveResumeImporter({
  fetchImpl = globalThis.fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new TypeError("A fetch implementation is required");
  }

  return async function importGoogleDriveResume(driveUrl) {
    const { fileId, kind, resourceKey } = parseGoogleDriveUrl(driveUrl);
    const downloadUrl = kind === "document"
      ? new URL(`https://docs.google.com/document/d/${fileId}/export`)
      : new URL("https://drive.google.com/uc");
    if (kind === "document") {
      downloadUrl.searchParams.set("format", "docx");
    } else {
      downloadUrl.searchParams.set("export", "download");
      downloadUrl.searchParams.set("id", fileId);
    }
    if (resourceKey && /^[A-Za-z0-9_-]{1,256}$/.test(resourceKey)) {
      downloadUrl.searchParams.set("resourcekey", resourceKey);
    }
    const signal = AbortSignal.timeout(timeoutMs);
    const { buffer, contentDisposition } = await fetchGoogleFile(
      downloadUrl.toString(),
      {
        fetchImpl,
        signal,
      }
    );

    let fileType;
    let extension;
    let mimeType;
    if (buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
      fileType = "PDF";
      extension = "pdf";
      mimeType = "application/pdf";
    } else if (
      buffer.length >= 4
      && buffer[0] === 0x50
      && buffer[1] === 0x4b
      && await hasDocxContents(buffer)
    ) {
      fileType = "DOCX";
      extension = "docx";
      mimeType = DOCX_MIME_TYPE;
    } else {
      throw createImportError(
        415,
        "DRIVE_IMPORT_UNSUPPORTED_FILE",
        "The Drive link must point to a valid PDF or DOCX resume."
      );
    }

    return {
      buffer,
      originalname: getFilename(contentDisposition, extension),
      mimetype: mimeType,
      resumeFileType: fileType,
    };
  };
}

module.exports = {
  createGoogleDriveResumeImporter,
  hasDocxContents,
  parseGoogleDriveUrl,
};
