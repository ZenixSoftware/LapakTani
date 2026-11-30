const express = require('express');
const fs = require('fs');
const { verifyToken } = require('../middlewares/authMiddleware');
const {
  normalizeCategory,
  sanitizeFilename,
  resolvePrivateFilePath,
  canAccessPrivateFile,
  mimeForFile,
} = require('../utils/privateFiles');

const router = express.Router();

/**
 * GET /api/files/private/:category/:filename
 * Authenticated proxy for identity documents (e-KTP, selfie+KTP, store SK).
 * Requires X-API-Key (global gateway) + Bearer JWT. Access: owner, Penyuluh, Super Admin.
 */
router.get('/private/:category/:filename', verifyToken, async (req, res) => {
  const category = normalizeCategory(req.params.category);
  const filename = sanitizeFilename(req.params.filename);

  if (!category || !filename) {
    return res.status(400).json({ success: false, message: 'Kategori atau nama berkas tidak valid.' });
  }

  try {
    const allowed = await canAccessPrivateFile(req.user, filename, category);
    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak. Dokumen identitas hanya dapat dilihat oleh pemilik, Penyuluh, atau Super Admin.',
      });
    }

    const filePath = resolvePrivateFilePath(category, filename);
    if (!filePath) {
      return res.status(404).json({ success: false, message: 'Berkas tidak ditemukan.' });
    }

    res.setHeader('Content-Type', mimeForFile(filePath));
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.setHeader('Content-Length', String(fs.statSync(filePath).size));
    return fs.createReadStream(filePath).pipe(res);
  } catch (error) {
    console.error('[FILES] Gagal menyajikan berkas privat:', error.message);
    return res.status(500).json({ success: false, message: 'Gagal memuat berkas.' });
  }
});

module.exports = router;
