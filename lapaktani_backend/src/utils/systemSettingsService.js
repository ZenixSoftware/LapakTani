const pool = require('../config/db');
const { CIPHER_PREFIX_V1, isEncrypted, encryptData, decryptData, reencryptLegacyValue } = require('./encryption');
const {
  AI_PROVIDERS,
  validateProvider,
  validateModelId,
  validateCustomBaseUrl,
} = require('./aiProviderClient');

const ALLOWED_AI_MODELS = [
  'gemini-3.8-flash',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
];

const DEFAULT_SETTINGS = {
  ai_rag_enabled: true,
  ai_provider: 'gemini',
  ai_base_url: '',
  ai_model: 'gemini-3.8-flash',
  public_registration_enabled: true,
  retail_auto_approve_enabled: true,
  google_oauth_client_id: '',
  portal_announcement_active: false,
  portal_announcement: '',
};

const SETTINGS_CACHE_TTL_MS = 30_000;
let cachedRowsMap = null;
let cachedAt = 0;
let tableEnsured = false;

function invalidateSettingsCache() {
  cachedRowsMap = null;
  cachedAt = 0;
}

function parseBoolSetting(raw, fallback = false) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw === 'boolean') return raw;
  const normalized = String(raw).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

/**
 * Mask sensitive API keys so raw secrets never leave the server in GET/PUT payloads.
 */
function maskApiKey(rawKey) {
  if (!rawKey) return null;
  const s = String(rawKey).trim();
  if (!s) return null;
  if (s.length <= 10) {
    return `${s.slice(0, 2)}${'•'.repeat(4)}${s.slice(-2)}`;
  }
  return `${s.slice(0, 4)}${'•'.repeat(8)}${s.slice(-4)}`;
}

function sanitizeAiModel(model) {
  const check = validateModelId(model);
  return check.valid ? check.value : DEFAULT_SETTINGS.ai_model;
}

function validateGeminiApiKeyInput(raw) {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) {
    return { valid: false, value: '', error: 'API Key Gemini wajib diisi.' };
  }
  if (value.length < 20 || value.length > 256) {
    return {
      valid: false,
      value: '',
      error: 'Panjang API Key Gemini harus antara 20 hingga 256 karakter.',
    };
  }
  if (/\s/.test(value)) {
    return {
      valid: false,
      value: '',
      error: 'API Key Gemini tidak boleh mengandung spasi atau baris baru.',
    };
  }
  return { valid: true, value, error: null };
}

async function ensureSystemSettingsTable() {
  if (tableEnsured) return;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS system_settings (
        setting_key VARCHAR(80) PRIMARY KEY,
        setting_value TEXT NULL,
        is_secret TINYINT(1) NOT NULL DEFAULT 0,
        updated_by VARCHAR(100) NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    tableEnsured = true;
  } catch (err) {
    tableEnsured = false;
    throw err;
  }
}

/**
 * One-time migration: re-encrypt legacy AES-256-CBC (enc:v1) secrets to AES-256-GCM (enc:v2)
 * under the dedicated ENCRYPTION_SECRET. Safe to run on every startup.
 */
async function reencryptLegacySecrets() {
  await ensureSystemSettingsTable();
  const [rows] = await pool.query(
    'SELECT setting_key, setting_value FROM system_settings WHERE setting_value LIKE ?',
    [`${CIPHER_PREFIX_V1}%`]
  );
  let migrated = 0;
  for (const row of rows) {
    const upgraded = reencryptLegacyValue(row.setting_value);
    if (upgraded && upgraded !== row.setting_value) {
      await pool.query('UPDATE system_settings SET setting_value = ? WHERE setting_key = ?', [upgraded, row.setting_key]);
      migrated += 1;
    } else {
      console.warn(`[SETTINGS] Secret '${row.setting_key}' (enc:v1) tidak dapat didekripsi dengan kunci lama; set ulang lewat panel Super Admin.`);
    }
  }
  if (migrated > 0) {
    cachedRowsMap = null;
    console.log(`[SETTINGS] ${migrated} secret dimigrasi dari AES-256-CBC (v1) ke AES-256-GCM (v2).`);
  }
  return migrated;
}

async function loadSettingsRowsMap() {
  if (cachedRowsMap && Date.now() - cachedAt < SETTINGS_CACHE_TTL_MS) {
    return cachedRowsMap;
  }
  try {
    await ensureSystemSettingsTable();
    const [rows] = await pool.query(
      'SELECT setting_key, setting_value, is_secret, updated_by, updated_at FROM system_settings'
    );
    const map = {};
    for (const row of rows) {
      map[row.setting_key] = row;
    }
    cachedRowsMap = map;
    cachedAt = Date.now();
    return map;
  } catch (err) {
    tableEnsured = false;
    console.warn('[SETTINGS] Fallback ke konfigurasi env (DB belum siap):', err.message);
    return {};
  }
}

function resolveGeminiFromMap(rowsMap, env = process.env) {
  const dbRow = rowsMap?.gemini_api_key;
  let dbKey = '';
  if (dbRow?.setting_value) {
    try {
      const decrypted = decryptData(dbRow.setting_value);
      // Guard: if decryption returned raw ciphertext, treat as unreadable instead of leaking
      dbKey = decrypted && !isEncrypted(decrypted)
        ? String(decrypted).trim()
        : '';
    } catch (_) {
      dbKey = '';
    }
  }

  const envKey = String(env.GEMINI_API_KEY || '').trim();
  const apiKey = dbKey || envKey;
  const source = dbKey ? 'database' : (envKey ? 'env' : 'none');
  const provider = validateProvider(rowsMap?.ai_provider?.setting_value || DEFAULT_SETTINGS.ai_provider);
  const baseUrl = String(rowsMap?.ai_base_url?.setting_value || '').trim();
  const providerDefaultModel = AI_PROVIDERS[provider]?.defaultModel || DEFAULT_SETTINGS.ai_model;
  const rawModel = String(rowsMap?.ai_model?.setting_value || '').trim();
  const model = rawModel ? sanitizeAiModel(rawModel) : providerDefaultModel;

  return {
    provider,
    baseUrl,
    apiKey,
    source,
    model,
    ragEnabled: parseBoolSetting(
      rowsMap?.ai_rag_enabled?.setting_value,
      DEFAULT_SETTINGS.ai_rag_enabled
    ),
    updatedAt: dbRow?.updated_at ? new Date(dbRow.updated_at).toISOString() : null,
    updatedBy: dbRow?.updated_by || null,
  };
}

/**
 * Pure serializer for Super Admin panel: never exposes plaintext or raw ciphertext secrets.
 */
function buildAdminSettingsView(rowsMap = {}, env = process.env) {
  const gemini = resolveGeminiFromMap(rowsMap, env);
  const dbGoogleClientId = String(rowsMap?.google_oauth_client_id?.setting_value || '').trim();
  const envGoogleClientId = String(env.GOOGLE_CLIENT_ID || '').trim();
  const googleSource = dbGoogleClientId ? 'database' : (envGoogleClientId ? 'env' : 'none');

  return {
    ai_key_configured: Boolean(gemini.apiKey),
    ai_key_source: gemini.source,
    ai_key_masked: maskApiKey(gemini.apiKey),
    ai_key_updated_at: gemini.updatedAt,
    ai_key_updated_by: gemini.updatedBy,
    ai_rag_enabled: gemini.ragEnabled,
    ai_provider: gemini.provider,
    ai_base_url: gemini.baseUrl,
    ai_model: gemini.model,
    ai_providers: Object.values(AI_PROVIDERS).map((p) => ({
      id: p.id,
      label: p.label,
      default_base_url: p.defaultBaseUrl,
      default_model: p.defaultModel,
    })),
    allowed_ai_models: [...ALLOWED_AI_MODELS],
    public_registration_enabled: parseBoolSetting(
      rowsMap?.public_registration_enabled?.setting_value,
      DEFAULT_SETTINGS.public_registration_enabled
    ),
    retail_auto_approve_enabled: parseBoolSetting(
      rowsMap?.retail_auto_approve_enabled?.setting_value,
      DEFAULT_SETTINGS.retail_auto_approve_enabled
    ),
    google_oauth_client_id: dbGoogleClientId,
    google_oauth_effective_source: googleSource,
    portal_announcement_active: parseBoolSetting(
      rowsMap?.portal_announcement_active?.setting_value,
      DEFAULT_SETTINGS.portal_announcement_active
    ),
    portal_announcement: String(rowsMap?.portal_announcement?.setting_value || '').trim(),
    security_status: {
      gateway_api_key_enforced: true,
      gateway_key_algorithm: 'crypto.timingSafeEqual (256-bit X-API-Key)',
      secret_encryption: 'AES-256-GCM (12-byte random IV, 128-bit auth tag)',
      rbac_scope: 'Super Admin Only (Role 6)',
    },
  };
}

/**
 * Non-secret runtime configuration exposed to Web/App clients guarded by X-API-Key.
 */
function buildPublicSettingsView(rowsMap = {}, env = process.env) {
  const dbGoogleClientId = String(rowsMap?.google_oauth_client_id?.setting_value || '').trim();
  const envGoogleClientId = String(env.GOOGLE_CLIENT_ID || '').trim();
  const provider = validateProvider(rowsMap?.ai_provider?.setting_value || DEFAULT_SETTINGS.ai_provider);

  return {
    ai_rag_enabled: parseBoolSetting(
      rowsMap?.ai_rag_enabled?.setting_value,
      DEFAULT_SETTINGS.ai_rag_enabled
    ),
    ai_provider: provider,
    ai_model: sanitizeAiModel(rowsMap?.ai_model?.setting_value),
    public_registration_enabled: parseBoolSetting(
      rowsMap?.public_registration_enabled?.setting_value,
      DEFAULT_SETTINGS.public_registration_enabled
    ),
    retail_auto_approve_enabled: parseBoolSetting(
      rowsMap?.retail_auto_approve_enabled?.setting_value,
      DEFAULT_SETTINGS.retail_auto_approve_enabled
    ),
    google_oauth_client_id: dbGoogleClientId || envGoogleClientId,
    portal_announcement_active: parseBoolSetting(
      rowsMap?.portal_announcement_active?.setting_value,
      DEFAULT_SETTINGS.portal_announcement_active
    ),
    portal_announcement: String(rowsMap?.portal_announcement?.setting_value || '').trim(),
  };
}

async function getEffectiveGeminiConfig() {
  const rowsMap = await loadSettingsRowsMap();
  const resolved = resolveGeminiFromMap(rowsMap, process.env);
  return {
    provider: resolved.provider,
    baseUrl: resolved.baseUrl,
    apiKey: resolved.apiKey,
    source: resolved.source,
    model: resolved.model,
    ragEnabled: resolved.ragEnabled,
  };
}

async function getEffectiveGoogleClientId() {
  const rowsMap = await loadSettingsRowsMap();
  const dbClientId = String(rowsMap?.google_oauth_client_id?.setting_value || '').trim();
  return dbClientId || String(process.env.GOOGLE_CLIENT_ID || '').trim();
}

async function getFeatureFlags() {
  const rowsMap = await loadSettingsRowsMap();
  return {
    publicRegistrationEnabled: parseBoolSetting(
      rowsMap?.public_registration_enabled?.setting_value,
      DEFAULT_SETTINGS.public_registration_enabled
    ),
    retailAutoApproveEnabled: parseBoolSetting(
      rowsMap?.retail_auto_approve_enabled?.setting_value,
      DEFAULT_SETTINGS.retail_auto_approve_enabled
    ),
    aiRagEnabled: parseBoolSetting(
      rowsMap?.ai_rag_enabled?.setting_value,
      DEFAULT_SETTINGS.ai_rag_enabled
    ),
    aiModel: sanitizeAiModel(rowsMap?.ai_model?.setting_value),
  };
}

async function getAdminSettingsView() {
  const rowsMap = await loadSettingsRowsMap();
  return buildAdminSettingsView(rowsMap, process.env);
}

async function getPublicSettingsView() {
  const rowsMap = await loadSettingsRowsMap();
  return buildPublicSettingsView(rowsMap, process.env);
}

async function upsertSetting(key, value, isSecret, actorLabel) {
  await pool.query(
    `INSERT INTO system_settings (setting_key, setting_value, is_secret, updated_by)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       setting_value = VALUES(setting_value),
       is_secret = VALUES(is_secret),
       updated_by = VALUES(updated_by)`,
    [key, value, isSecret ? 1 : 0, actorLabel || 'superadmin']
  );
}

async function updateSystemSettings(payload = {}, actorLabel = 'superadmin') {
  await ensureSystemSettingsTable();

  const actor = String(actorLabel || 'superadmin').slice(0, 100);
  const clearGeminiKey = payload.clear_gemini_key === true;

  if (clearGeminiKey) {
    await pool.query('DELETE FROM system_settings WHERE setting_key = ?', ['gemini_api_key']);
  } else if (
    Object.prototype.hasOwnProperty.call(payload, 'gemini_api_key') &&
    payload.gemini_api_key !== undefined &&
    String(payload.gemini_api_key).trim() !== ''
  ) {
    const check = validateGeminiApiKeyInput(payload.gemini_api_key);
    if (!check.valid) {
      const err = new Error(check.error);
      err.statusCode = 400;
      throw err;
    }
    const encryptedKey = encryptData(check.value);
    await upsertSetting('gemini_api_key', encryptedKey, true, actor);
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'ai_rag_enabled')) {
    await upsertSetting('ai_rag_enabled', String(Boolean(payload.ai_rag_enabled)), false, actor);
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'ai_provider') && payload.ai_provider !== undefined) {
    const cleanProvider = validateProvider(payload.ai_provider);
    await upsertSetting('ai_provider', cleanProvider, false, actor);
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'ai_base_url') && payload.ai_base_url !== undefined) {
    const urlCheck = validateCustomBaseUrl(payload.ai_base_url);
    if (!urlCheck.valid) {
      const err = new Error(urlCheck.error);
      err.statusCode = 400;
      throw err;
    }
    await upsertSetting('ai_base_url', urlCheck.value, false, actor);
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'ai_model') && payload.ai_model !== undefined) {
    const modelCheck = validateModelId(payload.ai_model);
    if (!modelCheck.valid) {
      const err = new Error(modelCheck.error);
      err.statusCode = 400;
      throw err;
    }
    await upsertSetting('ai_model', modelCheck.value, false, actor);
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'public_registration_enabled')) {
    await upsertSetting(
      'public_registration_enabled',
      String(Boolean(payload.public_registration_enabled)),
      false,
      actor
    );
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'retail_auto_approve_enabled')) {
    await upsertSetting(
      'retail_auto_approve_enabled',
      String(Boolean(payload.retail_auto_approve_enabled)),
      false,
      actor
    );
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'google_oauth_client_id')) {
    const clientId = String(payload.google_oauth_client_id || '').trim();
    if (clientId.length > 255 || /\s/.test(clientId)) {
      const err = new Error('Format Google OAuth Client ID tidak valid.');
      err.statusCode = 400;
      throw err;
    }
    await upsertSetting('google_oauth_client_id', clientId, false, actor);
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'portal_announcement_active')) {
    await upsertSetting(
      'portal_announcement_active',
      String(Boolean(payload.portal_announcement_active)),
      false,
      actor
    );
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'portal_announcement')) {
    const notice = String(payload.portal_announcement || '').trim().slice(0, 500);
    await upsertSetting('portal_announcement', notice, false, actor);
  }

  invalidateSettingsCache();
  return getAdminSettingsView();
}

module.exports = {
  reencryptLegacySecrets,
  ALLOWED_AI_MODELS,
  DEFAULT_SETTINGS,
  maskApiKey,
  sanitizeAiModel,
  validateGeminiApiKeyInput,
  buildAdminSettingsView,
  buildPublicSettingsView,
  ensureSystemSettingsTable,
  invalidateSettingsCache,
  getEffectiveGeminiConfig,
  getEffectiveAiConfig: getEffectiveGeminiConfig,
  getEffectiveGoogleClientId,
  getFeatureFlags,
  getAdminSettingsView,
  getPublicSettingsView,
  updateSystemSettings,
};
