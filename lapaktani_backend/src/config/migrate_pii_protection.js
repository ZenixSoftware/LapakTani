/**
 * PII protection migration (idempotent — safe to run on every startup).
 *
 * 1. NIK at rest: every NIK column becomes VARCHAR(255) holding AES-256-GCM ciphertext,
 *    with a sibling `nik_hash` (HMAC-SHA256 blind index) for lookups / uniqueness.
 *    Plaintext and legacy enc:v1 values are re-sealed; already-sealed rows are skipped.
 * 2. Identity files: e-KTP photos, selfie-with-KTP and store SK documents that legacy
 *    builds stored under public/uploads are moved to private_uploads/, their DB URLs are
 *    rewritten to /api/files/private/..., and ownership is recorded in `private_files`.
 */
const fs = require('fs');
const path = require('path');
const pool = require('./db');
const { encryptData, CIPHER_PREFIX_V2, computeBlindIndex } = require('../utils/encryption');
const { normalizeNik, revealNik } = require('../utils/nikProtection');
const {
  PRIVATE_DIRS,
  LEGACY_PUBLIC_DIRS,
  PUBLIC_UPLOADS_ROOT,
  ensurePrivateFilesTable,
  registerPrivateFile,
  getPrivateFileRecord,
  buildPrivateUrl,
  parsePrivateUrl,
  sanitizeFilename,
} = require('../utils/privateFiles');

const LOG = '[MIGRATION_PII]';

/** Known NIK columns. Any other column named like a NIK found in the schema is handled too. */
const KNOWN_NIK_COLUMNS = [
  { table: 'user_profiles', column: 'nik_number', uniqueHash: true },
  { table: 'store_applications', column: 'nik', uniqueHash: false },
];
const NIK_COLUMN_NAMES = ['nik', 'nik_number', 'nik_ktp'];

/** Columns holding identity documents: [table, url column, owner column, private category]. */
const IDENTITY_FILE_COLUMNS = [
  { table: 'farmer_profiles', column: 'ktp_image_url', owner: 'user_id', category: 'ktp' },
  { table: 'user_profiles', column: 'avatar_url', owner: 'user_id', category: 'ktp' }, // selfie holding the KTP
  { table: 'store_applications', column: 'dokumen_syarat_url', owner: 'user_id', category: 'store_sk' },
];

/** Public media columns: a file referenced here must stay public (never moved). */
const PUBLIC_MEDIA_COLUMNS = [
  ['products', 'image_url'],
  ['product_images', 'image_url'],
  ['b2b_harvest_pools', 'image_url'],
  ['educational_articles', 'image_url'],
  ['farmer_daily_logs', 'photo_url'],
  ['harvest_reports', 'foto_url'],
  ['pest_reports', 'photo_url'],
];

async function tableExists(db, table) {
  const [rows] = await db.query(
    'SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? LIMIT 1',
    [table]
  );
  return rows.length > 0;
}

async function getColumn(db, table, column) {
  const [rows] = await db.query(
    `SELECT DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, IS_NULLABLE FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
    [table, column]
  );
  return rows[0] || null;
}

async function getPrimaryKey(db, table) {
  const [rows] = await db.query(
    `SELECT COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = 'PRIMARY'
     ORDER BY ORDINAL_POSITION`,
    [table]
  );
  return rows.length === 1 ? rows[0].COLUMN_NAME : null;
}

async function getIndexes(db, table) {
  const [rows] = await db.query(
    `SELECT INDEX_NAME, NON_UNIQUE, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS cols
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
     GROUP BY INDEX_NAME, NON_UNIQUE`,
    [table]
  );
  return rows;
}

async function discoverNikColumns(db) {
  const targets = [];
  for (const known of KNOWN_NIK_COLUMNS) {
    if ((await tableExists(db, known.table)) && (await getColumn(db, known.table, known.column))) {
      targets.push(known);
    }
  }
  const [extra] = await db.query(
    `SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME IN (?)`,
    [NIK_COLUMN_NAMES]
  );
  for (const row of extra) {
    const exists = targets.some((t) => t.table === row.TABLE_NAME);
    if (!exists) targets.push({ table: row.TABLE_NAME, column: row.COLUMN_NAME, uniqueHash: false });
  }
  return targets;
}

async function ensureNikSchema(db, { table, column }) {
  const col = await getColumn(db, table, column);
  const isVarchar = col && String(col.DATA_TYPE).toLowerCase() === 'varchar';
  if (!isVarchar || Number(col.CHARACTER_MAXIMUM_LENGTH) < 255) {
    await db.query(`ALTER TABLE \`${table}\` MODIFY COLUMN \`${column}\` VARCHAR(255) NULL`);
    console.log(`${LOG} ${table}.${column} diperlebar ke VARCHAR(255) untuk ciphertext AES-256-GCM.`);
  }
  if (!(await getColumn(db, table, 'nik_hash'))) {
    await db.query(`ALTER TABLE \`${table}\` ADD COLUMN \`nik_hash\` VARCHAR(64) NULL AFTER \`${column}\``);
    console.log(`${LOG} Kolom ${table}.nik_hash (blind index) ditambahkan.`);
  }
}

/** Unique constraints on the ciphertext column are meaningless (random IV) — move them to nik_hash. */
async function ensureNikIndexes(db, { table, column, uniqueHash }) {
  const indexes = await getIndexes(db, table);
  for (const idx of indexes) {
    if (idx.INDEX_NAME !== 'PRIMARY' && Number(idx.NON_UNIQUE) === 0 && idx.cols === column) {
      await db.query(`ALTER TABLE \`${table}\` DROP INDEX \`${idx.INDEX_NAME}\``);
      console.log(`${LOG} UNIQUE index ${table}.${idx.INDEX_NAME} pada ciphertext dihapus (dipindah ke nik_hash).`);
    }
  }
  const hasHashIndex = indexes.some((idx) => idx.cols === 'nik_hash');
  if (hasHashIndex) return;
  const indexName = `idx_${table}_nik_hash`.slice(0, 64);
  if (uniqueHash) {
    try {
      await db.query(`ALTER TABLE \`${table}\` ADD UNIQUE INDEX \`${indexName}\` (\`nik_hash\`)`);
      return;
    } catch (err) {
      console.warn(`${LOG} UNIQUE index ${indexName} gagal (${err.message}); memakai index biasa.`);
    }
  }
  await db.query(`ALTER TABLE \`${table}\` ADD INDEX \`${indexName}\` (\`nik_hash\`)`);
}

/** Encrypts plaintext / v1 NIKs and fills nik_hash. Rows already sealed (v2 + hash) are skipped. */
async function backfillNikColumn(db, { table, column }) {
  const pk = await getPrimaryKey(db, table);
  if (!pk) {
    console.warn(`${LOG} ${table} tidak memiliki primary key tunggal; backfill NIK dilewati.`);
    return { scanned: 0, updated: 0, failed: 0 };
  }
  const [rows] = await db.query(
    `SELECT \`${pk}\` AS pk, \`${column}\` AS value, nik_hash FROM \`${table}\`
     WHERE \`${column}\` IS NOT NULL AND \`${column}\` <> ''`
  );
  let updated = 0;
  let failed = 0;
  for (const row of rows) {
    const stored = String(row.value);
    const alreadySealed = stored.startsWith(CIPHER_PREFIX_V2) && row.nik_hash;
    if (alreadySealed) continue;

    const plain = revealNik(stored);
    if (!plain) {
      failed += 1;
      console.warn(`${LOG} ${table}.${column} baris ${row.pk}: ciphertext tidak dapat didekripsi, dilewati.`);
      continue;
    }
    const digits = normalizeNik(plain);
    const cipher = stored.startsWith(CIPHER_PREFIX_V2) ? stored : encryptData(digits || plain);
    const hash = computeBlindIndex(digits);
    try {
      await db.query(`UPDATE \`${table}\` SET \`${column}\` = ?, nik_hash = ? WHERE \`${pk}\` = ?`, [
        cipher,
        hash,
        row.pk,
      ]);
      updated += 1;
    } catch (err) {
      failed += 1;
      console.warn(`${LOG} ${table}.${column} baris ${row.pk}: gagal dienkripsi (${err.message}).`);
    }
  }
  return { scanned: rows.length, updated, failed };
}

/** Returns the path relative to public/uploads ("products/x.jpg") for local upload URLs, else null. */
function localUploadRelativePath(url) {
  if (!url || typeof url !== 'string') return null;
  const clean = url.trim().split('?')[0].split('#')[0];
  const idx = clean.indexOf('uploads/');
  if (idx === -1) return null;
  const rel = clean.slice(idx + 'uploads/'.length);
  const parts = rel.split('/');
  if (parts.length !== 2) return null;
  const folder = parts[0].toLowerCase();
  const filename = sanitizeFilename(parts[1]);
  if (!/^[a-z0-9_-]+$/.test(folder) || !filename) return null;
  return { folder, filename };
}

async function isPublicMediaReference(db, filename) {
  for (const [table, column] of PUBLIC_MEDIA_COLUMNS) {
    if (!(await tableExists(db, table)) || !(await getColumn(db, table, column))) continue;
    const [rows] = await db.query(`SELECT 1 FROM \`${table}\` WHERE \`${column}\` LIKE ? LIMIT 1`, [`%/${filename}`]);
    if (rows.length > 0) return true;
  }
  return false;
}

/** Moves (or copies, when also used as public media) a legacy public file into private storage. */
function relocateFile(sourcePath, category, filename, keepSource) {
  const target = path.join(PRIVATE_DIRS[category], filename);
  if (!fs.existsSync(target)) {
    if (keepSource) fs.copyFileSync(sourcePath, target);
    else fs.renameSync(sourcePath, target);
  } else if (!keepSource && fs.existsSync(sourcePath)) {
    fs.unlinkSync(sourcePath);
  }
  return target;
}

async function migrateIdentityFiles(db) {
  const stats = { rewritten: 0, moved: 0, registered: 0, strayMoved: 0 };

  for (const ref of IDENTITY_FILE_COLUMNS) {
    if (!(await tableExists(db, ref.table)) || !(await getColumn(db, ref.table, ref.column))) continue;
    const [rows] = await db.query(
      `SELECT \`${ref.owner}\` AS owner_id, \`${ref.column}\` AS url FROM \`${ref.table}\`
       WHERE \`${ref.column}\` IS NOT NULL AND \`${ref.column}\` <> ''`
    );
    for (const row of rows) {
      const url = String(row.url);
      if (parsePrivateUrl(url)) continue; // already private

      const local = localUploadRelativePath(url);
      if (!local) continue; // external link (e.g. Google avatar) — leave untouched

      const sourcePath = path.join(PUBLIC_UPLOADS_ROOT, local.folder, local.filename);
      const isLegacyPrivateFolder = ['ktp', 'docs', 'kyc'].includes(local.folder);
      const fileExists = fs.existsSync(sourcePath);
      if (!fileExists && !isLegacyPrivateFolder) continue; // dangling public path: nothing to protect

      if (fileExists) {
        const keepSource = !isLegacyPrivateFolder && (await isPublicMediaReference(db, local.filename));
        if (keepSource) {
          console.warn(`${LOG} ${local.folder}/${local.filename} juga dipakai sebagai media publik; disalin, bukan dipindah.`);
        }
        relocateFile(sourcePath, ref.category, local.filename, keepSource);
        stats.moved += 1;

        const existing = await getPrivateFileRecord(local.filename, db);
        if (!existing) {
          await registerPrivateFile(
            { filename: local.filename, category: ref.category, ownerUserId: row.owner_id, source: 'legacy-migration' },
            db
          );
          stats.registered += 1;
        }
      }

      await db.query(
        `UPDATE \`${ref.table}\` SET \`${ref.column}\` = ? WHERE \`${ref.owner}\` = ? AND \`${ref.column}\` = ?`,
        [buildPrivateUrl(ref.category, local.filename), row.owner_id, url]
      );
      stats.rewritten += 1;
    }
  }

  // Unreferenced files left in legacy public identity folders: move them out of the public
  // mount (no owner → only Penyuluh / Super Admin can open them).
  for (const [category, dirs] of Object.entries(LEGACY_PUBLIC_DIRS)) {
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue;
      for (const name of fs.readdirSync(dir)) {
        const filename = sanitizeFilename(name);
        const sourcePath = path.join(dir, name);
        if (!filename || !fs.statSync(sourcePath).isFile()) continue;
        relocateFile(sourcePath, category, filename, false);
        if (!(await getPrivateFileRecord(filename, db))) {
          await registerPrivateFile({ filename, category, ownerUserId: null, source: 'legacy-stray' }, db);
        }
        stats.strayMoved += 1;
      }
    }
  }
  return stats;
}

async function runPiiProtectionMigration(db = pool) {
  await ensurePrivateFilesTable(db);

  const nikTargets = await discoverNikColumns(db);
  const nikStats = {};
  for (const target of nikTargets) {
    await ensureNikSchema(db, target);
    nikStats[`${target.table}.${target.column}`] = await backfillNikColumn(db, target);
    await ensureNikIndexes(db, target);
  }

  const fileStats = await migrateIdentityFiles(db);

  const nikUpdated = Object.values(nikStats).reduce((sum, s) => sum + s.updated, 0);
  if (nikUpdated > 0 || fileStats.rewritten > 0 || fileStats.strayMoved > 0) {
    console.log(`${LOG} NIK dienkripsi: ${JSON.stringify(nikStats)} | Berkas identitas: ${JSON.stringify(fileStats)}`);
  }
  return { nik: nikStats, files: fileStats };
}

module.exports = runPiiProtectionMigration;
module.exports.runPiiProtectionMigration = runPiiProtectionMigration;
module.exports.localUploadRelativePath = localUploadRelativePath;
