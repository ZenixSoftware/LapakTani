const { buildPrivateUrl, registerPrivateFile, deletePrivateFile, normalizeCategory } = require('../utils/privateFiles');
const { PRIVATE_UPLOAD_CATEGORIES } = require('../middlewares/uploadMiddleware');

const uploadCategorizedFile = (category = 'products') => async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Tidak ada file yang diunggah. Pastikan field berformat multipart/form-data dengan nama field "image", "file", atau "document".'
      });
    }

    const protocol = req.protocol;
    const host = req.get('host');
    const cleanCategory = ['products', 'ktp', 'docs', 'soil'].includes(category) ? category : 'products';
    const isPrivate = PRIVATE_UPLOAD_CATEGORIES.has(cleanCategory);
    let relativeUrl = `/uploads/${cleanCategory}/${req.file.filename}`;

    if (isPrivate) {
      // Identity documents: owner-bound, never publicly reachable.
      const privateCategory = normalizeCategory(cleanCategory);
      relativeUrl = buildPrivateUrl(privateCategory, req.file.filename);
      try {
        await registerPrivateFile({
          filename: req.file.filename,
          category: privateCategory,
          ownerUserId: req.user.id,
        });
      } catch (registryErr) {
        deletePrivateFile(relativeUrl);
        throw registryErr;
      }
    }
    const publicUrl = `${protocol}://${host}${relativeUrl}`;

    return res.status(200).json({
      success: true,
      message: `File kategori ${cleanCategory} berhasil diunggah dengan verifikasi magic bytes.`,
      data: {
        category: cleanCategory,
        filename: req.file.filename,
        url: publicUrl,
        image_url: publicUrl,
        relative_url: relativeUrl,
        size: req.file.size,
        mimetype: req.file.mimetype,
        is_private: isPrivate
      }
    });
  } catch (error) {
    console.error('[UPLOAD] Error processing upload:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Gagal memproses unggahan file.'
    });
  }
};

const uploadProductImage = uploadCategorizedFile('products');

module.exports = {
  uploadProductImage,
  uploadCategorizedFile
};
