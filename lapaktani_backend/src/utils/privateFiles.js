/**
 * Private identity documents (e-KTP photos, selfie-with-KTP, store SK / legal docs).
 *
 * Files live in lapaktani_backend/private_uploads/<category>/ — outside the public
 * `/uploads` static mount — and are only served through
 *   GET /api/files/private/:category/:filename
 * which requires X-API-Key + JWT and passes canAccessPrivateFile().
 *
 * Ownership is taken from the `private_files` registry written at upload time
 * (or by the legacy migration), never from URLs a user stored in their own
 * profile row — otherwise anyone could claim another user's file.
 */
const fs = require('fs');
const path = require('path');
const pool = require('../config/db');

const BACKEND_ROOT = path.resolve(__dirname, '../..');
const PRIVATE_UPLOADS_ROOT = path.join(BACKEND_ROOT, 'private_uploads');
const PUBLIC_UPLOADS_ROOT = path.join(BACKEND_ROOT, 'public', 'uploads');

const PRIVATE_DIRS = {
  ktp: path.join(PRIVATE_UPLOADS_ROOT, 'ktp'),
  store_sk: path.join(PRIVATE_UPLOADS_ROOT, 'store_sk'),
};

/** Legacy public folders that may still hold files of each private category (read-only fallback). */
const LEGACY_PUBLIC_DIRS = {
  ktp: [path.join(PUBLIC_UPLOADS_ROOT, 'ktp')],
  store_sk: [path.join(PUBLIC_UPLOADS_ROOT, 'docs'), path.join(PUBLIC_UPLOADS_ROOT, 'kyc')],
};

/** Public /uploads sub-paths that must never be served statically (sensitive legacy folders). */
const BLOCKED_PUBLIC_UPLOAD_PREFIXES = ['/ktp', '/docs', '/kyc'];

const CATEGORY_ALIASES = {
  ktp: 'ktp',
  'e-ktp': 'ktp',
  selfie: 'ktp',
  store_sk: 'store_sk',
  'store-sk': 'store_sk',
  docs: 'store_sk',
  kyc: 'store_sk',
};

const PRIVATE_ROUTE_PREFIX = '/api/files/private';
const SAFE_FILENAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/;

const PRIVILEGED_ROLE_IDS = new Set([2, 6]); // penyuluh, superadmin
const PRIVILEGED_ROLE_NAMES = new Set(['penyuluh', 'superadmin']);

for (const dir of Object.values(PRIVATE_DIRS)) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

const normalizeCategory = (raw) => CATEGORY_ALIASES[String(raw || '').trim().toLowerCase()] || null;

/**
 * Returns the bare filename if it is safe (no path separators, no traversal), else null.
 */
function sanitizeFilename(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch (_) {
    return null;
  }
  const base = path.basename(decoded);
  if (base !== decoded || base.includes('..') || !SAFE_FILENAME.test(base)) return null;
  return base;
}

const buildPrivateUrl = (category, filename) => `${PRIVATE_ROUTE_PREFIX}/${category}/${filename}`;

/**
 * Parses any stored URL form (absolute, relative, legacy /uploads/...) into
 * { category, filename } for private documents, or null.
 */
function parsePrivateUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const clean = url.trim().split('?')[0];
  const privateMatch = clean.match(/\/api\/files\/private\/([A-Za-z_-]+)\/([^/]+)$/);
  if (privateMatch) {
    const category = normalizeCategory(privateMatch[1]);
    const filename = sanitizeFilename(privateMatch[2]);
    return category && filename ? { category, filename } : null;
  }
  return null;
}

/** Resolves a file path inside the allowed directories for the category, or null. */
function resolvePrivateFilePath(category, filename) {
  const cat = normalizeCategory(category);
  const safe = sanitizeFilename(filename);
  if (!cat || !safe) return null;
  const candidates = [PRIVATE_DIRS[cat], ...(LEGACY_PUBLIC_DIRS[cat] || [])];
  for (const dir of candidates) {
    const full = path.resolve(dir, safe);
    if (!full.startsWith(dir + path.sep)) continue;
    if (fs.existsSync(full) && fs.statSync(full).isFile()) return full;
  }
  return null;
}

let registryEnsured = false;
async function ensurePrivateFilesTable(db = pool) {
  if (registryEnsured) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS private_files (
      filename VARCHAR(255) NOT NULL PRIMARY KEY,
      category VARCHAR(32) NOT NULL,
      owner_user_id VARCHAR(64) NULL,
      source VARCHAR(32) NOT NULL DEFAULT 'upload',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_private_files_owner (owner_user_id)
    )
  `);
  registryEnsured = true;
}

async function registerPrivateFile({ filename, category, ownerUserId, source = 'upload' }, db = pool) {
  await ensurePrivateFilesTable(db);
  await db.query(
    `INSERT INTO private_files (filename, category, owner_user_id, source)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE owner_user_id = COALESCE(owner_user_id, VALUES(owner_user_id))`,
    [filename, normalizeCategory(category), ownerUserId || null, source]
  );
}

async function getPrivateFileRecord(filename, db = pool) {
  await ensurePrivateFilesTable(db);
  const [rows] = await db.query(
    'SELECT filename, category, owner_user_id FROM private_files WHERE filename = ? LIMIT 1',
    [filename]
  );
  return rows[0] || null;
}

const isPrivilegedViewer = (user) =>
  Boolean(user) &&
  (PRIVILEGED_ROLE_IDS.has(Number(user.role_id)) ||
    PRIVILEGED_ROLE_NAMES.has(String(user.role || '').toLowerCase()));

/**
 * RBAC: Penyuluh & Super Admin may read any identity document (verification desks);
 * everyone else only the files registered to their own user id.
 */
async function canAccessPrivateFile(user, filename, category) {
  if (!user || !user.id) return false;
  if (isPrivilegedViewer(user)) return true;
  const record = await getPrivateFileRecord(filename);
  if (!record || !record.owner_user_id) return false;
  if (normalizeCategory(record.category) !== normalizeCategory(category)) return false;
  return String(record.owner_user_id) === String(user.id);
}

/**
 * Validates that a client-supplied document URL is a private file owned by userId.
 * Returns the canonical relative URL, null for empty input, or throws (code PRIVATE_FILE_FORBIDDEN).
 */
async function claimOwnedPrivateUrl(url, userId, expectedCategory) {
  if (!url || !String(url).trim()) return null;
  const parsed = parsePrivateUrl(url);
  if (!parsed) {
    const err = new Error('Dokumen identitas harus diunggah melalui endpoint unggah dokumen privat.');
    err.code = 'PRIVATE_FILE_FORBIDDEN';
    throw err;
  }
  const record = await getPrivateFileRecord(parsed.filename);
  const categoryOk = !expectedCategory || parsed.category === normalizeCategory(expectedCategory);
  if (!record || String(record.owner_user_id) !== String(userId) || !categoryOk) {
    const err = new Error('Dokumen tidak ditemukan atau bukan milik akun Anda.');
    err.code = 'PRIVATE_FILE_FORBIDDEN';
    throw err;
  }
  return buildPrivateUrl(parsed.category, parsed.filename);
}

/** Matches legacy public paths of private categories, e.g. "uploads/docs/x.pdf" or "http://h/uploads/kyc/y.jpg". */
const LEGACY_PRIVATE_PATH = /(?:^|\/)uploads\/(ktp|docs|kyc)\/([^/?#]+)$/i;

function legacyPathToPrivateUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const match = url.trim().split('?')[0].match(LEGACY_PRIVATE_PATH);
  if (!match) return null;
  const category = normalizeCategory(match[1]);
  const filename = sanitizeFilename(match[2]);
  return category && filename ? buildPrivateUrl(category, filename) : null;
}

/**
 * Normalises a free-text store document field: private URLs must be owned by userId,
 * legacy public paths of private folders are rewritten to the private proxy form,
 * anything else (e.g. an external link) is kept as typed.
 */
async function normalizeStoreDocumentUrl(url, userId) {
  if (!url || !String(url).trim()) return null;
  if (parsePrivateUrl(url)) return claimOwnedPrivateUrl(url, userId);
  return legacyPathToPrivateUrl(url) || String(url).trim();
}

/** Deletes a private file (used for rollback of orphan uploads). */
function deletePrivateFile(url) {
  const parsed = parsePrivateUrl(url);
  if (!parsed) return;
  const full = path.resolve(PRIVATE_DIRS[parsed.category], parsed.filename);
  if (full.startsWith(PRIVATE_DIRS[parsed.category] + path.sep) && fs.existsSync(full)) {
    try {
      fs.unlinkSync(full);
    } catch (_) {}
  }
}

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
};
const mimeForFile = (filePath) => MIME_BY_EXT[path.extname(filePath).toLowerCase()] || 'application/octet-stream';

module.exports = {
  PRIVATE_UPLOADS_ROOT,
  PUBLIC_UPLOADS_ROOT,
  PRIVATE_DIRS,
  LEGACY_PUBLIC_DIRS,
  BLOCKED_PUBLIC_UPLOAD_PREFIXES,
  PRIVATE_ROUTE_PREFIX,
  normalizeCategory,
  sanitizeFilename,
  buildPrivateUrl,
  parsePrivateUrl,
  resolvePrivateFilePath,
  ensurePrivateFilesTable,
  registerPrivateFile,
  getPrivateFileRecord,
  isPrivilegedViewer,
  canAccessPrivateFile,
  claimOwnedPrivateUrl,
  legacyPathToPrivateUrl,
  normalizeStoreDocumentUrl,
  deletePrivateFile,
  mimeForFile,
};
