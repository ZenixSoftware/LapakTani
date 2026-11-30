const jwt = require('jsonwebtoken');
require('dotenv').config({ quiet: true });

const ROLE_ID_MAP = {
  1: 'petani',
  2: 'penyuluh',
  3: 'admin',
  4: 'pembeli',
  5: 'dinas',
  6: 'superadmin'
};

const ROLE_NAME_TO_ID = {
  petani: 1,
  penyuluh: 2,
  admin: 3,
  pembeli: 4,
  dinas: 5,
  superadmin: 6
};

const MIN_JWT_SECRET_LENGTH = 32;
const KNOWN_WEAK_JWT_SECRETS = new Set(['lapaktani_secret_2026', 'your_jwt_secret_key_here']);

const getJwtSecret = () => {
  const secret = String(process.env.JWT_SECRET || '').trim();
  if (secret.length < MIN_JWT_SECRET_LENGTH || KNOWN_WEAK_JWT_SECRETS.has(secret)) {
    throw new Error(
      `JWT_SECRET wajib di-set (minimal ${MIN_JWT_SECRET_LENGTH} karakter acak, bukan nilai contoh). ` +
        "Buat dengan: node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\""
    );
  }
  return secret;
};

/** Throws at startup if JWT_SECRET is missing or weak. */
const assertJwtConfigured = () => {
  getJwtSecret();
};

/**
 * Sign a multi-role JWT across the 6 LapakTani roles (petani, penyuluh, admin, pembeli, dinas, superadmin)
 */
const signUserToken = (userPayload = {}, options = {}) => {
  const normalizedRole = String(
    userPayload.role || ROLE_ID_MAP[Number(userPayload.role_id)] || 'pembeli'
  ).toLowerCase();
  const resolvedRoleId = Number(userPayload.role_id) || ROLE_NAME_TO_ID[normalizedRole] || 4;
  const payload = {
    id: userPayload.id,
    email: userPayload.email,
    role_id: resolvedRoleId,
    role: ROLE_ID_MAP[resolvedRoleId] || normalizedRole,
    admin_tier: userPayload.admin_tier || null,
    is_b2b_verified: Boolean(userPayload.is_b2b_verified),
    is_chairman: Boolean(userPayload.is_chairman),
  };

  return jwt.sign(payload, getJwtSecret(), {
    expiresIn: options.expiresIn || process.env.JWT_EXPIRES_IN || '7d',
  });
};

/**
 * Verify a raw JWT string and return the decoded payload
 */
const verifyRawToken = (token) => {
  return jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
};

const verifyToken = (req, res, next) => {
  const authHeader = req.headers.authorization || req.headers.Authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Akses ditolak. Token tidak disediakan.'
    });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = verifyRawToken(token);
    req.user = decoded;
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: 'Token tidak valid atau telah kedaluwarsa.'
    });
  }
};

/**
 * Decodes JWT if present, otherwise proceeds with req.user undefined.
 * Useful for telemetry ingestion endpoints shared by IoT devices and logged-in farmers/PPL.
 */
const optionalVerifyToken = (req, res, next) => {
  const authHeader = req.headers.authorization || req.headers.Authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1];
    try {
      req.user = verifyRawToken(token);
    } catch (_) {
      req.user = undefined;
    }
  }
  next();
};

const requireRole = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Akses tidak sah. Token otentikasi diperlukan.'
      });
    }

    const userRoleId = Number(req.user.role_id);
    const canonicalById = ROLE_ID_MAP[userRoleId] || '';
    const userRole = (req.user.role || canonicalById).toLowerCase();
    const isChairman = Boolean(req.user.is_chairman);

    const isAuthorized = allowedRoles.some((role) => {
      if (typeof role === 'number') {
        return userRoleId === role;
      }
      const target = String(role).toLowerCase();
      if (userRole === target || canonicalById === target) {
        return true;
      }
      if (target === 'penyuluh' && userRoleId === 2) return true;
      if (target === 'admin' && (userRoleId === 3 || isChairman)) return true;
      if (target === 'dinas' && userRoleId === 5) return true;
      if (target === 'superadmin' && (userRoleId === 6 || userRole === 'superadmin')) return true;
      if (target === 'petani' && userRoleId === 1) return true;
      if (target === 'pembeli' && userRoleId === 4) return true;
      if ((userRoleId === 6 || userRole === 'superadmin') && ['admin', 'dinas', 'penyuluh', 'superadmin'].includes(target)) return true;
      return false;
    });

    if (!isAuthorized) {
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak. Anda tidak memiliki izin untuk mengakses resource ini.'
      });
    }

    next();
  };
};

module.exports = {
  verifyToken,
  optionalVerifyToken,
  requireRole,
  signUserToken,
  verifyRawToken,
  assertJwtConfigured,
  ROLE_ID_MAP,
  ROLE_NAME_TO_ID
};
