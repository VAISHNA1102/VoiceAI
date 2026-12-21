const jwt = require("jsonwebtoken");
const { MAX_RESUME_SIZE } = require("../middleware/resume-upload");
const { hasDocxContents } = require("./google-drive-resume-importer");

const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REQUEST_TIMEOUT_MS = 30000;
const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const GOOGLE_DOCUMENT_MIME_TYPE = "application/vnd.google-apps.document";
const SUPPORTED_MIME_TYPES = new Set([
  "application/pdf",
  DOCX_MIME_TYPE,
  GOOGLE_DOCUMENT_MIME_TYPE
]);
const FILE_ID_PATTERN = /^[A-Za-z0-9_-]{10,200}$/;

function createDriveError(statusCode, code, publicMessage) {
  const error = new Error(publicMessage);
  error.statusCode = statusCode;
  error.code = code;
  error.publicMessage = publicMessage;
  return error;
}

function parseGoogleDriveFolderUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw createDriveError(400, "DRIVE_FOLDER_INVALID_LINK", "Enter a valid Google Drive folder link.");
  }

  if (
    url.protocol !== "https:"
    || url.hostname !== "drive.google.com"
    || url.username
    || url.password
    || (url.port && url.port !== "443")
  ) {
    throw createDriveError(400, "DRIVE_FOLDER_INVALID_LINK", "Enter a valid Google Drive folder link.");
  }

  const match = url.pathname.match(
    /^\/(?:drive\/(?:u\/\d+\/)?folders|folders)\/([A-Za-z0-9_-]{10,200})\/?$/
  );
  const resourceKey = url.searchParams.get("resourcekey");
  if (
    !match
    || (resourceKey && !/^[A-Za-z0-9_-]{1,256}$/.test(resourceKey))
  ) {
    throw createDriveError(
      400,
      "DRIVE_FOLDER_INVALID_LINK",
      "Use a Google Drive folder link, not an individual file link."
    );
  }

  return {
    folderId: match[1],
    ...(resourceKey ? { resourceKey } : {})
  };
}

function isSupportedResumeFile(file) {
  const name = typeof file.name === "string" ? file.name : "";
  const mimeType = typeof file.mimeType === "string" ? file.mimeType : "";
  return SUPPORTED_MIME_TYPES.has(mimeType)
    || /\.(?:pdf|docx)$/i.test(name);
}

function getResumeType(buffer) {
  if (buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
    return { fileType: "PDF", extension: "pdf", mimeType: "application/pdf" };
  }
  if (
    buffer.length >= 4
    && buffer[0] === 0x50
    && buffer[1] === 0x4b
  ) {
    return hasDocxContents(buffer).then((valid) => (
      valid
        ? { fileType: "DOCX", extension: "docx", mimeType: DOCX_MIME_TYPE }
        : null
    ));
  }
  return null;
}

function createGoogleDriveFolderClient({
  env = process.env,
  fetchImpl = globalThis.fetch,
  timeoutMs = REQUEST_TIMEOUT_MS
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new TypeError("A fetch implementation is required");
  }

  let tokenCache = null;
  let tokenExpiry = 0;

  function getCredentials() {
    const email = env.GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL;
    const privateKey = env.GOOGLE_DRIVE_SERVICE_ACCOUNT_PRIVATE_KEY;
    if (!email || !privateKey) {
      throw createDriveError(
        503,
        "DRIVE_FOLDER_NOT_CONFIGURED",
        "Google Drive folder import is not configured. Ask an administrator to configure the Drive service account."
      );
    }
    return {
      email,
      privateKey: privateKey.replace(/\\n/g, "\n")
    };
  }

  async function getAccessToken() {
    const now = Math.floor(Date.now() / 1000);
    if (tokenCache && tokenExpiry > now + 60) {
      return tokenCache;
    }

    const credentials = getCredentials();
    const assertion = jwt.sign(
      {
        iss: credentials.email,
        scope: "https://www.googleapis.com/auth/drive.readonly",
        aud: TOKEN_URL,
        iat: now,
        exp: now + 3600
      },
      credentials.privateKey,
      { algorithm: "RS256" }
    );

    let response;
    try {
      response = await fetchImpl(TOKEN_URL, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
          assertion
        }),
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch {
      throw createDriveError(
        503,
        "DRIVE_FOLDER_AUTH_UNAVAILABLE",
        "Google Drive authentication is temporarily unavailable. Try again later."
      );
    }

    if (!response.ok) {
      throw createDriveError(
        503,
        "DRIVE_FOLDER_AUTH_UNAVAILABLE",
        "Google Drive authentication failed. Ask an administrator to verify the service-account configuration."
      );
    }

    let tokenData;
    try {
      tokenData = await response.json();
    } catch {
      tokenData = null;
    }
    if (
      !tokenData
      || typeof tokenData.access_token !== "string"
      || !Number.isFinite(tokenData.expires_in)
    ) {
      throw createDriveError(
        503,
        "DRIVE_FOLDER_AUTH_UNAVAILABLE",
        "Google Drive authentication returned an invalid response."
      );
    }

    tokenCache = tokenData.access_token;
    tokenExpiry = now + tokenData.expires_in;
    return tokenCache;
  }

  function permissionError(isFolder) {
    return createDriveError(
      422,
      isFolder ? "DRIVE_FOLDER_ACCESS_DENIED" : "DRIVE_FILE_ACCESS_DENIED",
      isFolder
        ? "The folder cannot be accessed or listed. Share it with the configured Google service account as a Viewer, then try again."
        : "This file is unavailable to the Google service account. Check that it is still in the shared folder and try again."
    );
  }

  async function apiRequest(path, query, resourceKey, isFolder = false) {
    const token = await getAccessToken();
    const url = new URL(`${DRIVE_API_BASE}${path}`);
    for (const [key, value] of Object.entries(query || {})) {
      url.searchParams.set(key, value);
    }
    const headers = { authorization: `Bearer ${token}` };
    if (resourceKey) {
      headers["X-Goog-Drive-Resource-Keys"] = resourceKey;
    }

    let response;
    try {
      response = await fetchImpl(url, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch {
      throw createDriveError(
        503,
        "DRIVE_FOLDER_API_UNAVAILABLE",
        "Google Drive could not be reached. Try again later."
      );
    }

    if (response.status === 403 || response.status === 404) {
      throw permissionError(isFolder);
    }
    if (response.status === 429) {
      throw createDriveError(
        503,
        "DRIVE_FOLDER_RATE_LIMITED",
        "Google Drive is temporarily rate limited. Try again later."
      );
    }
    if (!response.ok) {
      throw createDriveError(
        502,
        "DRIVE_FOLDER_API_ERROR",
        "Google Drive could not complete this request. Try again later."
      );
    }
    return response;
  }

  async function getFolder(folderId, resourceKey) {
    const response = await apiRequest(
      `/files/${encodeURIComponent(folderId)}`,
      { fields: "id,name,mimeType", supportsAllDrives: "true" },
      resourceKey ? `${folderId}/${resourceKey}` : null,
      true
    );
    let folder;
    try {
      folder = await response.json();
    } catch {
      folder = null;
    }
    if (
      !folder
      || folder.id !== folderId
      || folder.mimeType !== "application/vnd.google-apps.folder"
      || typeof folder.name !== "string"
    ) {
      throw createDriveError(400, "DRIVE_FOLDER_INVALID_LINK", "The link does not point to a Google Drive folder.");
    }
    return { id: folder.id, name: folder.name };
  }

  async function listFiles(folderId, resourceKey) {
    const files = [];
    let pageToken;
    do {
      const query = {
        q: `'${folderId}' in parents and trashed = false`,
        pageSize: "1000",
        fields: "nextPageToken,files(id,name,mimeType,size,resourceKey)",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true"
      };
      if (pageToken) query.pageToken = pageToken;
      const response = await apiRequest(
        "/files",
        query,
        resourceKey ? `${folderId}/${resourceKey}` : null,
        true
      );
      let data;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      if (!data || !Array.isArray(data.files)) {
        throw createDriveError(
          502,
          "DRIVE_FOLDER_LIST_INVALID",
          "Google Drive returned an invalid folder listing."
        );
      }
      files.push(...data.files);
      pageToken = data.nextPageToken;
    } while (pageToken);
    return files;
  }

  async function readResponseBuffer(response) {
    if (!response.body) {
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length > MAX_RESUME_SIZE) {
        throw createDriveError(413, "DRIVE_FILE_TOO_LARGE", "Resume files must be 5 MB or smaller.");
      }
      return buffer;
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > MAX_RESUME_SIZE) {
        await response.body.cancel().catch(() => {});
        throw createDriveError(413, "DRIVE_FILE_TOO_LARGE", "Resume files must be 5 MB or smaller.");
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, size);
  }

  async function downloadResume(file, folderId, folderResourceKey) {
    if (!isSupportedResumeFile(file)) {
      throw createDriveError(
        415,
        "DRIVE_FILE_UNSUPPORTED",
        "Only valid PDF and DOCX resumes are supported."
      );
    }
    const declaredSize = Number(file.size);
    if (Number.isFinite(declaredSize) && declaredSize > MAX_RESUME_SIZE) {
      throw createDriveError(413, "DRIVE_FILE_TOO_LARGE", "Resume files must be 5 MB or smaller.");
    }
    const resourceKeys = [];
    if (folderResourceKey) resourceKeys.push(`${folderId}/${folderResourceKey}`);
    if (file.resourceKey) resourceKeys.push(`${file.id}/${file.resourceKey}`);
    const keyHeader = resourceKeys.length ? resourceKeys.join(",") : null;
    const isGoogleDoc = file.mimeType === GOOGLE_DOCUMENT_MIME_TYPE;
    const query = isGoogleDoc ? { mimeType: "application/pdf" } : { alt: "media" };
    const path = isGoogleDoc
      ? `/files/${encodeURIComponent(file.id)}/export`
      : `/files/${encodeURIComponent(file.id)}`;
    const response = await apiRequest(path, query, keyHeader);
    const buffer = await readResponseBuffer(response);
    const resumeType = await getResumeType(buffer);
    if (!resumeType) {
      throw createDriveError(
        415,
        "DRIVE_FILE_INVALID_CONTENT",
        "The file content is not a valid PDF or DOCX resume."
      );
    }

    const rawName = typeof file.name === "string" ? file.name : "resume";
    const baseName = rawName.split(/[\\/]/).pop().replace(/\.[^.]+$/, "") || "resume";
    const originalname = `${baseName}.${resumeType.extension}`.slice(0, 255);
    if (/[\u0000-\u001f\u007f]/.test(originalname)) {
      throw createDriveError(400, "DRIVE_FILE_INVALID_NAME", "The Drive filename is invalid.");
    }
    return {
      buffer,
      originalname,
      mimetype: resumeType.mimeType,
      resumeFileType: resumeType.fileType
    };
  }

  return {
    getConfiguredServiceAccountEmail() {
      return env.GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL || null;
    },
    isConfigured() {
      return Boolean(
        env.GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL
        && env.GOOGLE_DRIVE_SERVICE_ACCOUNT_PRIVATE_KEY
      );
    },
    parseFolderUrl: parseGoogleDriveFolderUrl,
    async validateFolder(folderId, resourceKey) {
      const folder = await getFolder(folderId, resourceKey);
      const files = await listFiles(folderId, resourceKey);
      return { folder, files };
    },
    listFiles,
    downloadResume
  };
}

module.exports = {
  createGoogleDriveFolderClient,
  parseGoogleDriveFolderUrl
};
