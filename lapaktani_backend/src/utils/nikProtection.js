/**
 * NIK (Nomor Induk Kependudukan) protection helpers.
 *
 * Storage: the NIK column holds AES-256-GCM ciphertext (encryptData) and a
 * sibling `nik_hash` column holds an HMAC-SHA256 blind index (computeBlindIndex)
 * used for lookups and uniqueness. Plaintext NIK is never written to MySQL.
 *
 * Presentation: callers get a masked NIK by default; only Penyuluh (role 2) and
 * Super Admin (role 6) may see the full NIK for identity verification.
 */
const { encryptData, decryptData, isEncrypted, maskNik, computeBlindIndex } = require('./encryption');

const FULL_NIK_ROLE_IDS = new Set([2, 6]);
const FULL_NIK_ROLE_NAMES = new Set(['penyuluh', 'superadmin']);

/** Digits-only normalisation (strips spaces, dots, dashes). */
const normalizeNik = (raw) => (raw === undefined || raw === null ? '' : String(raw).replace(/\D/g, ''));

const isValidNik = (digits) => /^\d{16}$/.test(String(digits || ''));

/** A value the client echoed back from a masked response, e.g. "3529**********01". */
const isMaskedNik = (raw) => typeof raw === 'string' && raw.includes('*');

/**
 * Encrypt + blind-index a NIK. Returns null for empty input.
 * Throws an Error with code 'INVALID_NIK' when not exactly 16 digits.
 */
function sealNik(raw) {
  const digits = normalizeNik(raw);
  if (!digits) return null;
  if (!isValidNik(digits)) {
    const err = new Error('NIK harus terdiri dari 16 digit angka.');
    err.code = 'INVALID_NIK';
    throw err;
  }
  return { cipher: encryptData(digits), hash: computeBlindIndex(digits) };
}

/** Plaintext NIK from a stored value (v2/v1 ciphertext or legacy plaintext), or null. */
function revealNik(stored) {
  if (stored === undefined || stored === null || stored === '') return null;
  const plain = decryptData(stored);
  if (!plain || isEncrypted(plain)) return null;
  return String(plain);
}

const canViewFullNik = (user) => {
  if (!user) return false;
  return (
    FULL_NIK_ROLE_IDS.has(Number(user.role_id)) ||
    FULL_NIK_ROLE_NAMES.has(String(user.role || '').toLowerCase())
  );
};

/** { value, masked } — value is the full NIK only for authorised verifiers. */
function presentNik(stored, viewer) {
  const plain = revealNik(stored);
  if (!plain) return { value: null, masked: null };
  const masked = maskNik(plain);
  return { value: canViewFullNik(viewer) ? plain : masked, masked };
}

/**
 * Returns a copy of a DB row with its NIK column(s) presented for the viewer
 * (full for Penyuluh / Super Admin, masked otherwise) and nik_hash removed.
 */
function withPresentedNik(row, viewer, fields = ['nik', 'nik_number']) {
  if (!row || typeof row !== 'object') return row;
  const { nik_hash: _omitHash, ...rest } = row;
  let masked = null;
  for (const field of fields) {
    if (!(field in rest)) continue;
    const view = presentNik(rest[field], viewer);
    rest[field] = view.value;
    masked = masked || view.masked;
  }
  rest.nik_masked = masked;
  return rest;
}

module.exports = {
  withPresentedNik,
  normalizeNik,
  isValidNik,
  isMaskedNik,
  sealNik,
  revealNik,
  canViewFullNik,
  presentNik,
};
