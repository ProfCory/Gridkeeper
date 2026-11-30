import { BattleBoardState, DriveFileSummary } from '../types/board';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const GOOGLE_DOC_MIME = 'application/vnd.google-apps.document';

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Google Drive session expired. Please sign in again.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

async function handleDriveResponse(res: Response): Promise<Response> {
  if (res.status === 401) {
    throw new DriveAuthExpiredError();
  }
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data?.error?.message) {
        detail = data.error.message;
      }
    } catch {
      // ignore non-JSON body
    }
    throw new Error(`Google Drive error: ${detail}`);
  }
  return res;
}

/**
 * Extract a Google Drive or Google Docs file ID from a URL or return the trimmed ID directly.
 */
export function extractDriveFileId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Match /d/<FILE_ID> (Drive file or Google Docs URL)
  const dMatch = trimmed.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
  if (dMatch && dMatch[1]) return dMatch[1];

  // Match ?id=<FILE_ID>
  const idMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idMatch && idMatch[1]) return idMatch[1];

  // Raw ID fallback
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

/**
 * List JSON, text, and Google Doc files from the user's Google Drive.
 */
export async function listDriveFiles(
  accessToken: string,
  searchQuery = ''
): Promise<DriveFileSummary[]> {
  const mimeFilter =
    "(mimeType='application/json' or mimeType='text/plain' or mimeType='text/markdown' or mimeType='application/vnd.google-apps.document' or name contains '.json' or name contains '.md' or name contains '.txt')";
  const safeSearch = searchQuery.trim().replace(/'/g, "\\'");
  const qParts = ['trashed = false', mimeFilter];
  if (safeSearch) {
    qParts.push(`name contains '${safeSearch}'`);
  }

  const params = new URLSearchParams({
    q: qParts.join(' and '),
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '25',
  });

  const res = await handleDriveResponse(
    await fetch(`${DRIVE_API_BASE}/files?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
  );

  const data = await res.json();
  return Array.isArray(data.files) ? (data.files as DriveFileSummary[]) : [];
}

/**
 * Fetch metadata for a single Google Drive file (lightweight check for modifiedTime).
 */
export async function getDriveFileMeta(
  accessToken: string,
  fileId: string
): Promise<DriveFileSummary> {
  const params = new URLSearchParams({
    fields: 'id,name,mimeType,modifiedTime,webViewLink',
  });
  const res = await handleDriveResponse(
    await fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    )
  );
  return (await res.json()) as DriveFileSummary;
}

/**
 * Read raw text content of a Google Drive file.
 * Supports both binary/text files (.json, .txt) and Google Docs (via plain-text export).
 */
export async function readDriveFileContent(
  accessToken: string,
  fileId: string,
  knownMimeType?: string
): Promise<{ text: string; meta: DriveFileSummary }> {
  const meta = await getDriveFileMeta(accessToken, fileId);
  const mime = knownMimeType || meta.mimeType;

  const url =
    mime === GOOGLE_DOC_MIME
      ? `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}/export?mimeType=text/plain`
      : `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`;

  const res = await handleDriveResponse(
    await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    })
  );

  const text = await res.text();
  return { text, meta };
}

/**
 * Update an existing Google Drive file's content with the serialized JSON board state.
 * Note: For Google Docs, Drive v3 supports media upload with text/plain to replace document text.
 */
export async function updateDriveFileContent(
  accessToken: string,
  fileId: string,
  state: BattleBoardState,
  mimeType: string
): Promise<DriveFileSummary> {
  const serialized = JSON.stringify(
    {
      ...state,
      updatedAt: new Date().toISOString(),
    },
    null,
    2
  );

  const uploadMime =
    mimeType === GOOGLE_DOC_MIME ? 'text/plain; charset=UTF-8' : 'application/json; charset=UTF-8';

  const res = await handleDriveResponse(
    await fetch(
      `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name,mimeType,modifiedTime,webViewLink`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': uploadMime,
        },
        body: serialized,
      }
    )
  );

  return (await res.json()) as DriveFileSummary;
}

/**
 * Create a new JSON battle board file in Google Drive.
 */
export async function createDriveFile(
  accessToken: string,
  fileName: string,
  state: BattleBoardState,
  asGoogleDoc = false
): Promise<DriveFileSummary> {
  const cleanName = asGoogleDoc
    ? fileName.trim() || 'Battle Board State'
    : fileName.trim().endsWith('.json')
      ? fileName.trim()
      : `${fileName.trim() || 'battle-board'}.json`;

  const metadata = {
    name: cleanName,
    mimeType: asGoogleDoc ? GOOGLE_DOC_MIME : 'application/json',
  };

  const serialized = JSON.stringify(
    {
      ...state,
      updatedAt: new Date().toISOString(),
    },
    null,
    2
  );

  const boundary = 'gridkeeper_drive_boundary_7319';
  const mediaType = asGoogleDoc ? 'text/plain' : 'application/json';
  const body =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mediaType}; charset=UTF-8\r\n\r\n` +
    `${serialized}\r\n` +
    `--${boundary}--`;

  const res = await handleDriveResponse(
    await fetch(
      `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      }
    )
  );

  return (await res.json()) as DriveFileSummary;
}

/**
 * Update an existing Markdown, plain text, or Google Doc file in Google Drive.
 */
export async function updateDriveTextFileContent(
  accessToken: string,
  fileId: string,
  content: string,
  mimeType: string
): Promise<DriveFileSummary> {
  const uploadMime =
    mimeType === 'text/markdown'
      ? 'text/markdown; charset=UTF-8'
      : 'text/plain; charset=UTF-8';

  const res = await handleDriveResponse(
    await fetch(
      `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name,mimeType,modifiedTime,webViewLink`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': uploadMime,
        },
        body: content,
      }
    )
  );

  return (await res.json()) as DriveFileSummary;
}

/**
 * Create a new Markdown (.md), plain text (.txt), or Google Doc file in Google Drive.
 */
export async function createDriveTextFile(
  accessToken: string,
  fileName: string,
  content: string,
  asGoogleDoc = false
): Promise<DriveFileSummary> {
  const trimmed = fileName.trim() || 'campaign-notes.md';
  const hasTextExt = /\.(md|txt)$/i.test(trimmed);
  const cleanName = asGoogleDoc
    ? trimmed.replace(/\.(md|txt)$/i, '')
    : hasTextExt
      ? trimmed
      : `${trimmed}.md`;

  const isMarkdown = !asGoogleDoc && /\.md$/i.test(cleanName);
  const metadata = {
    name: cleanName,
    mimeType: asGoogleDoc
      ? GOOGLE_DOC_MIME
      : isMarkdown
        ? 'text/markdown'
        : 'text/plain',
  };

  const boundary = 'gridkeeper_drive_text_boundary_9184';
  const mediaType = asGoogleDoc
    ? 'text/plain'
    : isMarkdown
      ? 'text/markdown'
      : 'text/plain';
  const body =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mediaType}; charset=UTF-8\r\n\r\n` +
    `${content}\r\n` +
    `--${boundary}--`;

  const res = await handleDriveResponse(
    await fetch(
      `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      }
    )
  );

  return (await res.json()) as DriveFileSummary;
}
