const crypto = require('crypto');

/**
 * LapakTani at-rest encryption.
 *
 * v2 (current): AES-256-GCM, 12-byte random IV, 16-byte auth tag.
 *   Format: enc:v2:<ivHex>:<tagHex>:<cipherHex>
 *   Key:    SHA-256(ENCRYPTION_SECRET) — a dedicated server-only secret.
 *
 * v1 (legacy, decrypt-only): AES-256-CBC, 16-byte IV.
 *   Format: enc:v1:<ivHex>:<cipherHex>
 *   Key:    derived from LAPAKTANI_API_KEY / JWT_SECRET / old hardcoded string.
 *   LAPAKTANI_API_KEY ships inside the web & mobile clients, so v1 data must be
 *   re-encrypted to v2 (see reencryptLegacyValue / migrate_reencrypt_v2.js).
 */

const CIPHER_PREFIX_V1 = 'enc:v1:';
const CIPHER_PREFIX_V2 = 'enc:v2:';
const CIPHER_PREFIX = CIPHER_PREFIX_V2;
const ALGORITHM = 'aes-256-gcm';
const LEGACY_ALGORITHM = 'aes-256-cbc';
const LEGACY_HARDCODED_SECRET = 'lapaktani_aes256_master_key_2026';
const MIN_SECRET_LENGTH = 32;

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest();

function getEncryptionSecret() {
  const secret = String(process.env.ENCRYPTION_SECRET || '').trim();
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `ENCRYPTION_SECRET wajib di-set (minimal ${MIN_SECRET_LENGTH} karakter) dan tidak boleh sama dengan LAPAKTANI_API_KEY. ` +
        "Buat dengan: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\""
    );
  }
  if (secret === String(process.env.LAPAKTANI_API_KEY || '').trim()) {
    throw new Error('ENCRYPTION_SECRET tidak boleh sama dengan LAPAKTANI_API_KEY (key tersebut ikut ter-bundle di aplikasi klien).');
  }
  return secret;
}

function deriveEncryptionKey() {
  return sha256(getEncryptionSecret());
}

/** Keys that older builds may have used for v1 ciphertext, in the order they were tried. */
function legacyKeyCandidates() {
  const sources = [
    process.env.LEGACY_ENCRYPTION_SECRET,
    process.env.LAPAKTANI_API_KEY,
    process.env.JWT_SECRET,
    LEGACY_HARDCODED_SECRET,
  ]
    .map((s) => (s === undefined || s === null ? '' : String(s)))
    .filter(Boolean);
  return [...new Set(sources)].map(sha256);
}

function isEncrypted(value) {
  if (value === undefined || value === null) return false;
  const str = String(value);
  return str.startsWith(CIPHER_PREFIX_V2) || str.startsWith(CIPHER_PREFIX_V1);
}

/**
 * Encrypt plaintext UTF-8 string with AES-256-GCM (v2).
 */
function encryptData(plainText) {
  if (plainText === undefined || plainText === null || plainText === '') {
    return null;
  }
  const str = String(plainText);
  if (str.startsWith(CIPHER_PREFIX_V2)) {
    return str;
  }
  if (str.startsWith(CIPHER_PREFIX_V1)) {
    return reencryptLegacyValue(str);
  }

  const key = deriveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(str, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${CIPHER_PREFIX_V2}${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptV2(body) {
  const parts = body.split(':');
  if (parts.length !== 3) return null;
  const [ivHex, tagHex, encryptedHex] = parts;
  const decipher = crypto.createDecipheriv(ALGORITHM, deriveEncryptionKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(encryptedHex, 'hex')), decipher.final()]).toString('utf8');
}

function decryptV1(body) {
  const parts = body.split(':');
  if (parts.length !== 2) return null;
  const [ivHex, encryptedHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  for (const key of legacyKeyCandidates()) {
    try {
      const decipher = crypto.createDecipheriv(LEGACY_ALGORITHM, key, iv);
      let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      return decrypted;
    } catch (_) {
      // wrong key -> bad padding; try the next candidate
    }
  }
  return null;
}

/**
 * Decrypt a value produced by encryptData (v2) or the legacy v1 format.
 * Unencrypted legacy values are returned unchanged. If decryption fails the
 * original ciphertext is returned (callers can detect this with isEncrypted).
 */
function decryptData(cipherPayload) {
  if (cipherPayload === undefined || cipherPayload === null) {
    return cipherPayload;
  }
  const str = String(cipherPayload);
  try {
    if (str.startsWith(CIPHER_PREFIX_V2)) {
      const result = decryptV2(str.slice(CIPHER_PREFIX_V2.length));
      return result === null ? str : result;
    }
    if (str.startsWith(CIPHER_PREFIX_V1)) {
      const result = decryptV1(str.slice(CIPHER_PREFIX_V1.length));
      return result === null ? str : result;
    }
  } catch (err) {
    console.error('[ENCRYPTION] Gagal mendekripsi payload:', err.message);
    return str;
  }
  return str;
}

/**
 * Converts a v1 ciphertext to v2. Returns the input unchanged when it is not v1
 * or cannot be decrypted with any legacy key.
 */
function reencryptLegacyValue(value) {
  if (value === undefined || value === null) return value;
  const str = String(value);
  if (!str.startsWith(CIPHER_PREFIX_V1)) return str;
  const plain = decryptV1(str.slice(CIPHER_PREFIX_V1.length));
  return plain === null ? str : encryptData(plain);
}

function encryptJsonPayload(obj) {
  return encryptData(JSON.stringify(obj ?? {}));
}

function decryptJsonPayload(cipherText) {
  const raw = decryptData(cipherText);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return raw;
  }
}

function maskNik(nik) {
  const raw = decryptData(nik);
  if (!raw || isEncrypted(raw)) return '';
  const s = String(raw).trim();
  if (s.length <= 6) return '*'.repeat(s.length);
  return `${s.slice(0, 4)}${'*'.repeat(Math.max(4, s.length - 6))}${s.slice(-2)}`;
}

function verifyEncryptionSelfTest() {
  const probeText = `LapakTani-NIK-3529010101900001@${Date.now()}`;
  const sampleCipher = encryptData(probeText);
  const roundtrip = decryptData(sampleCipher);
  return {
    algorithm: 'AES-256-GCM',
    ivLengthBytes: 12,
    authTagLengthBytes: 16,
    keyLengthBits: 256,
    roundtripVerified: roundtrip === probeText,
    sampleCipherPrefix: sampleCipher ? `${sampleCipher.slice(0, 28)}...` : null,
  };
}

/**
 * Deterministic HMAC-SHA256 blind index for equality lookups / uniqueness on
 * encrypted values (e.g. NIK). Input is normalised to digits only. The HMAC key
 * is derived from ENCRYPTION_SECRET with a domain-separation label so the index
 * can never be used to recover the AES key. Returns null for empty input.
 */
function computeBlindIndex(plainText) {
  if (plainText === undefined || plainText === null) return null;
  const normalized = String(plainText).replace(/D/g, '');
  if (!normalized) return null;
  const hmacKey = crypto
    .createHash('sha256')
    .update(`lapaktani:blind-index:v1:${getEncryptionSecret()}`)
    .digest();
  return crypto.createHmac('sha256', hmacKey).update(normalized).digest('hex');
}

/** Throws at startup if the encryption secret is missing or unsafe. */
function assertEncryptionConfigured() {
  getEncryptionSecret();
}

module.exports = {
  CIPHER_PREFIX,
  CIPHER_PREFIX_V1,
  CIPHER_PREFIX_V2,
  ALGORITHM,
  isEncrypted,
  encryptData,
  decryptData,
  reencryptLegacyValue,
  encryptJsonPayload,
  decryptJsonPayload,
  maskNik,
  computeBlindIndex,
  verifyEncryptionSelfTest,
  assertEncryptionConfigured,
};
