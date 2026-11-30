/**
 * ============================================================================
 * LAPAKTANI BACKEND - [US-14, US-15, US-16] ORDER & ATOMIC STOCK ENGINE
 * ============================================================================
 * Module       : Controllers / Orders & Transactions
 * User Stories : [US-14] Checkout Transaksi & Atomic Stock Locking
 *                [US-15] Pemotongan Stok Otomatis Saat Settlement
 *                [US-16] Notifikasi Pesanan Masuk & Pelacakan Logistik
 * Author       : Moch. Ilham Abdul Aziz (MochIlham05 - 3125522014)
 * Architecture : MySQL2 Transactions, Row-Level Locking (FOR UPDATE),
 *                AES-256 Payload Encryption, JobQueue Background Dispatch
 * ============================================================================
 */

const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/db');
const chatRealtimeHub = require('../utils/chatRealtimeHub');
const redisClient = require('../config/redis');
const { encryptJsonPayload } = require('../utils/encryption');
const { notifyTransactionEvent } = require('../utils/notificationService');
const { calculateHybridRefundFee, recordPlatformFeeLedger } = require('../utils/refundHelper');

const PAYMENT_GATEWAY_SERVER_KEY = process.env.PAYMENT_GATEWAY_SERVER_KEY || process.env.MIDTRANS_SERVER_KEY || '';

/**
 * Generate unique invoice number: INV/YYYYMMDD/LPK/<unique-hex>
 */
const generateInvoiceNumber = () => {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hex = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `INV/${yyyy}${mm}${dd}/LPK/${hex}`;
};

/**
 * Generate payment details (VA, QRIS, Expiry, and step-by-step instructions)
 */
const generatePaymentDetails = (channel, totalAmount, orderId, invoiceNumber, existingRef = null) => {
  const cleanChannel = (channel || 'LAPAKPAY_SIMULATOR').toUpperCase();
  const now = new Date();
  const isQris = cleanChannel.includes('QRIS') || cleanChannel.includes('GOPAY') || cleanChannel.includes('OVO');
  const expiryDurationMs = isQris ? 15 * 60 * 1000 : 24 * 60 * 60 * 1000;
  const expiredAt = new Date(now.getTime() + expiryDurationMs);

  let paymentRef = existingRef || null;
  let channelName = '';
  let instructions = [];

  if (cleanChannel.includes('BCA')) {
    channelName = 'BCA Virtual Account';
    instructions = [
      { step: 1, title: 'Buka BCA mobile', desc: 'Pilih menu m-Transfer > BCA Virtual Account.' },
      { step: 2, title: 'Masukkan Nomor VA', desc: `Masukkan nomor ${paymentRef || 'Virtual Account resmi'} dan pilih Send.` },
      { step: 3, title: 'Konfirmasi Pembayaran', desc: `Periksa nominal Rp ${Number(totalAmount).toLocaleString('id-ID')} dan nama merchant LapakTani, lalu masukkan PIN m-BCA.` }
    ];
  } else if (cleanChannel.includes('MANDIRI')) {
    channelName = 'Mandiri Virtual Account';
    instructions = [
      { step: 1, title: 'Buka Livin\' by Mandiri', desc: 'Pilih menu Bayar > Multipayment / Virtual Account.' },
      { step: 2, title: 'Masukkan Kode Perusahaan', desc: `Pilih penyedia jasa LapakTani atau ketik ${paymentRef || 'nomor VA resmi'}.` },
      { step: 3, title: 'Konfirmasi & Bayar', desc: `Pastikan nominal tepat Rp ${Number(totalAmount).toLocaleString('id-ID')} lalu masukkan PIN Livin.` }
    ];
  } else if (cleanChannel.includes('BNI')) {
    channelName = 'BNI Virtual Account';
    instructions = [
      { step: 1, title: 'Buka BNI Mobile Banking', desc: 'Pilih menu Transfer > Virtual Account Billing.' },
      { step: 2, title: 'Input Nomor Tagihan', desc: `Masukkan ${paymentRef || 'nomor VA resmi'} pada tab Input Baru.` },
      { step: 3, title: 'Konfirmasi Transaksi', desc: `Periksa rincian tagihan dan selesaikan dengan Password Transaksi.` }
    ];
  } else if (cleanChannel.includes('BRI')) {
    channelName = 'BRI Virtual Account (BRIVA)';
    instructions = [
      { step: 1, title: 'Buka BRImo', desc: 'Pilih menu Pembayaran > BRIVA.' },
      { step: 2, title: 'Masukkan Nomor BRIVA', desc: `Ketikkan nomor ${paymentRef || 'nomor BRIVA resmi'} lalu klik Lanjut.` },
      { step: 3, title: 'Selesaikan Pembayaran', desc: `Verifikasi pesanan LapakTani Rp ${Number(totalAmount).toLocaleString('id-ID')} dan masukkan PIN BRImo.` }
    ];
  } else if (cleanChannel.includes('QRIS')) {
    channelName = 'QRIS (Semua Bank & E-Wallet)';
    instructions = [
      { step: 1, title: 'Buka Aplikasi Pembayaran', desc: 'Buka GoPay, OVO, Dana, ShopeePay, BCA Mobile, atau m-Banking pilihan Anda.' },
      { step: 2, title: 'Pindai Kode QRIS', desc: 'Pilih menu Scan / QRIS lalu arahkan kamera ke kode QR yang tampil di layar.' },
      { step: 3, title: 'Konfirmasi Nominal', desc: `Pastikan nominal tertera Rp ${Number(totalAmount).toLocaleString('id-ID')} ke LapakTani Official, lalu masukkan PIN.` }
    ];
  } else if (cleanChannel.includes('TRANSFER')) {
    channelName = 'Transfer Bank Manual';
    paymentRef = existingRef || '7720192831';
    instructions = [
      { step: 1, title: 'Transfer ke Rekening Resmi', desc: 'Transfer ke Bank BCA 7720192831 a.n. PT Lapak Tani Nusantara.' },
      { step: 2, title: 'Nominal Pas', desc: `Pastikan mentransfer tepat Rp ${Number(totalAmount).toLocaleString('id-ID')} hingga 3 digit terakhir.` },
      { step: 3, title: 'Verifikasi Otomatis', desc: 'Sistem payment gateway kami akan memverifikasi mutasi dalam 1-5 menit.' }
    ];
  } else {
    channelName = 'LapakPay Simulator';
    paymentRef = existingRef || 'SIMULATOR-INSTANT';
    instructions = [
      { step: 1, title: 'Pembayaran Instan', desc: 'Saldo terpotong langsung secara otomatis.' }
    ];
  }

  return {
    payment_channel: cleanChannel,
    channel_name: channelName,
    payment_reference: paymentRef,
    payment_expired_at: expiredAt.toISOString(),
    is_qris: isQris,
    qr_string: isQris ? paymentRef : null,
    instructions: instructions
  };
};

/**
 * Checkout Pemesanan & Pembuatan Invoice (US-13 & US-14)
 * Endpoint: POST /api/orders/checkout
 * ACID Transaction: START TRANSACTION -> COMMIT with ROLLBACK on any failure
 */
const checkoutOrder = async (req, res) => {
  const userId = req.user ? req.user.id : null;
  if (!userId) {
    return res.status(401).json({
      success: false,
      message: 'Akses ditolak. Pengguna belum diautentikasi.'
    });
  }
  const callerRole = String(req.user?.role || '').toLowerCase();
  const callerRoleId = Number(req.user?.role_id || 0);
  if (callerRole === 'admin' || callerRoleId === 3) {
    return res.status(403).json({
      success: false,
      code: 'SELLER_CANNOT_BUY',
      message: 'Akun Penjual tidak dapat melakukan pembelian. Silakan beralih ke akun Pembeli.'
    });
  }

  const {
    items,
    delivery_address,
    shipping_fee = 0,
    courier_service = 'Kurir Pendingin Mitra',
    payment_method = 'LAPAKPAY_SIMULATOR'
  } = req.body || {};

  if (!items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({
      success: false,
      message: 'Keranjang belanja kosong atau daftar item pesanan tidak valid.'
    });
  }

  if (!delivery_address || typeof delivery_address !== 'string' || delivery_address.trim().length === 0) {
    return res.status(400).json({
      success: false,
      message: 'Alamat pengiriman panen wajib diisi.'
    });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const invoiceNumber = generateInvoiceNumber();
    const orderId = `ORD-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const cleanAddress = delivery_address.trim();
    const numericShippingFee = Math.max(0, Number(shipping_fee) || 0);

    let itemsSubtotal = 0;
    const validatedOrderItems = [];

    // 1. Extract unique product IDs and sort deterministically to prevent deadlocks
    const sortedProductIds = [...new Set(items.map(i => i.product_id || i.productId || i.id))].sort((a, b) => {
      const numA = Number(a);
      const numB = Number(b);
      if (!isNaN(numA) && !isNaN(numB)) {
        return numA - numB;
      }
      return String(a).localeCompare(String(b));
    });

    if (sortedProductIds.length === 0 || sortedProductIds.some(id => !id)) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: 'Item pesanan memiliki ID produk yang tidak valid.'
      });
    }

    // 2. Query and lock rows in explicit ascending order
    let productRows;
    try {
      [productRows] = await connection.query(
        `SELECT id, stock_kg, COALESCE(price_per_kg, price, 0) AS price,
                discount_percent, discount_price, is_wholesale_enabled, min_wholesale_qty, wholesale_price,
                title, image_url, farmer_id
         FROM products WHERE id IN (?) ORDER BY id ASC FOR UPDATE`,
        [sortedProductIds]
      );
    } catch (_) {
      [productRows] = await connection.query(
        'SELECT id, stock_kg, COALESCE(price_per_kg, price, 0) AS price, title, image_url, farmer_id FROM products WHERE id IN (?) ORDER BY id ASC FOR UPDATE',
        [sortedProductIds]
      );
    }

    const productMap = new Map();
    for (const p of productRows) {
      productMap.set(String(p.id), p);
    }

    // Aggregate requested quantities per product
    const requestedQtyMap = new Map();
    for (const item of items) {
      const pid = String(item.product_id || item.productId || item.id);
      const qty = Math.max(1, parseInt(item.quantity || item.qty || 1, 10));
      requestedQtyMap.set(pid, (requestedQtyMap.get(pid) || 0) + qty);
    }

    // 3. Validate availability strictly
    for (const pid of sortedProductIds) {
      const product = productMap.get(String(pid));
      if (!product) {
        await connection.rollback();
        return res.status(404).json({
          success: false,
          message: `Produk pertanian dengan ID #${pid} tidak ditemukan dalam etalase.`
        });
      }

      const requestedQty = requestedQtyMap.get(String(pid)) || 0;
      const availableStock = Number(product.stock_kg || 0);

      if (availableStock < requestedQty) {
        await connection.rollback();
        return res.status(400).json({
          success: false,
          message: `Stok untuk produk ${product.title} tidak mencukupi (Tersedia: ${availableStock} kg, diminta: ${requestedQty} kg).`
        });
      }
    }

    // Build validated order items and calculate subtotal using seller-configured Retail / Discount / Partai B2B tier
    let discountSaved = 0;
    let anyPartaiB2B = false;
    let appliedUnitPrice = null;

    for (const item of items) {
      const pid = String(item.product_id || item.productId || item.id);
      const product = productMap.get(pid);
      const quantity = Math.max(1, parseInt(item.quantity || item.qty || 1, 10));
      const basePrice = Number(product.price || 0);
      const wholesaleEnabled =
        product.is_wholesale_enabled === undefined || product.is_wholesale_enabled === null
          ? true
          : Boolean(Number(product.is_wholesale_enabled));
      const minWholesaleQty = Math.max(2, parseInt(product.min_wholesale_qty || 30, 10));
      const wholesalePrice = Number(product.wholesale_price || Math.round(basePrice * 0.85));
      const discountPct = Number(product.discount_percent || 0);
      const discountPrice = Number(product.discount_price || 0);

      let pricePerUnit = basePrice;
      let itemTier = 'RETAIL';

      if (wholesaleEnabled && quantity >= minWholesaleQty && wholesalePrice > 0) {
        pricePerUnit = wholesalePrice;
        itemTier = 'PARTAI_B2B';
        anyPartaiB2B = true;
      } else if (discountPct > 0 && discountPrice > 0 && discountPrice < basePrice) {
        pricePerUnit = discountPrice;
      } else if (basePrice <= 0 && item.price_per_unit) {
        pricePerUnit = Number(item.price_per_unit);
      }

      if (basePrice > pricePerUnit) {
        discountSaved += (basePrice - pricePerUnit) * quantity;
      }
      if (appliedUnitPrice === null) {
        appliedUnitPrice = pricePerUnit;
      }

      const subtotal = pricePerUnit * quantity;
      itemsSubtotal += subtotal;

      validatedOrderItems.push({
        product_id: pid,
        title: product.title,
        grade_id: item.grade_id || item.gradeId || null,
        quantity: quantity,
        price_per_unit: pricePerUnit,
        base_price: basePrice,
        order_tier: itemTier,
        subtotal: subtotal,
        image_url: product.image_url,
        farmer_id: product.farmer_id
      });
    }

    const orderTier = anyPartaiB2B ? 'PARTAI_B2B' : 'RETAIL';
    const wholesaleAgreementAccepted =
      req.body.wholesale_agreement_accepted === true ||
      Number(req.body.wholesale_agreement_accepted) === 1 ||
      anyPartaiB2B
        ? 1
        : 0;
    const wholesaleAgreementNote = req.body.wholesale_agreement_note
      ? String(req.body.wholesale_agreement_note).trim()
      : (anyPartaiB2B ? 'Pembelian Partai (B2B) mengikuti minimum kuantitas dan harga grosir penjual.' : null);

    const totalAmount = itemsSubtotal + numericShippingFee;

    // 4. Exact deduction: UPDATE products SET stock_kg = stock_kg - ? WHERE id = ?
    for (const [pid, qty] of requestedQtyMap.entries()) {
      await connection.query(
        'UPDATE products SET stock_kg = stock_kg - ? WHERE id = ?',
        [qty, pid]
      );
    }

    // 5. Payment method handling (LapakPay Simulator vs Payment Gateway Channels)
    const isSimulator = String(payment_method || 'LAPAKPAY_SIMULATOR').toUpperCase() === 'LAPAKPAY_SIMULATOR';
    const paymentDetails = isSimulator
      ? generatePaymentDetails(payment_method, totalAmount, orderId, invoiceNumber)
      : {
          payment_channel: payment_method || 'MIDTRANS',
          channel_name: payment_method,
          payment_reference: null,
          payment_expired_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          instructions: []
        };

    let initialPaymentStatus = isSimulator ? 'PAID' : 'PENDING';
    let initialOrderStatus = isSimulator ? 'PROCESSING' : 'WAITING_PAYMENT';
    let userWalletBalance = 2500000;
    let remainingBalance = 2500000;

    if (isSimulator) {
      let hasWalletColumn = false;
      try {
        const [walletRows] = await connection.query(
          'SELECT wallet_balance FROM user_profiles WHERE id = ? OR user_id = ? LIMIT 1',
          [userId, userId]
        );
        if (walletRows.length > 0 && walletRows[0].wallet_balance !== null && walletRows[0].wallet_balance !== undefined) {
          userWalletBalance = Number(walletRows[0].wallet_balance);
          hasWalletColumn = true;
        }
      } catch (_) {}

      if (userWalletBalance < totalAmount) {
        await connection.rollback();
        return res.status(400).json({
          success: false,
          message: `Saldo LapakPay tidak mencukupi. Saldo saat ini: Rp ${userWalletBalance.toLocaleString('id-ID')}, total tagihan: Rp ${totalAmount.toLocaleString('id-ID')}.`
        });
      }

      remainingBalance = Math.max(0, userWalletBalance - totalAmount);
      if (hasWalletColumn) {
        await connection.query(
          'UPDATE user_profiles SET wallet_balance = ? WHERE id = ? OR user_id = ?',
          [remainingBalance, userId, userId]
        );
      }
    }

    // 6. Insert record into orders table (dual-schema alignment + tiered pricing + US-14 payment gateway support)
    try {
      await connection.query(
        `INSERT INTO orders
         (id, user_id, buyer_id, invoice_number, order_code, total_amount, total_payment, payment_method, payment_status, order_status, delivery_address, shipping_address, shipping_fee, payment_channel, payment_reference, payment_expired_at, order_tier, applied_unit_price, discount_saved, wholesale_agreement_accepted, wholesale_agreement_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
        [
          orderId,
          userId,
          userId,
          invoiceNumber,
          invoiceNumber,
          totalAmount,
          totalAmount,
          payment_method || 'LAPAKPAY_SIMULATOR',
          initialPaymentStatus,
          initialOrderStatus,
          cleanAddress,
          cleanAddress,
          numericShippingFee,
          isSimulator ? 'LapakPay Simulator' : (payment_method || null),
          isSimulator ? invoiceNumber : null,
          isSimulator ? null : new Date(Date.now() + 24 * 60 * 60 * 1000),
          orderTier,
          appliedUnitPrice,
          discountSaved,
          wholesaleAgreementAccepted,
          wholesaleAgreementNote
        ]
      );
    } catch (_) {
      // Fallback if payment_channel / payment_reference columns are not in legacy table
      await connection.query(
        `INSERT INTO orders
         (id, user_id, buyer_id, invoice_number, order_code, total_amount, total_payment, payment_method, payment_status, order_status, delivery_address, shipping_address, shipping_fee, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
        [
          orderId,
          userId,
          userId,
          invoiceNumber,
          invoiceNumber,
          totalAmount,
          totalAmount,
          payment_method || 'LAPAKPAY_SIMULATOR',
          initialPaymentStatus,
          initialOrderStatus,
          cleanAddress,
          cleanAddress,
          numericShippingFee
        ]
      );
    }

    // 7. Insert detail records into order_items table (dual-schema alignment for quantity/qty_kg and price_per_unit/unit_price)
    for (const item of validatedOrderItems) {
      const orderItemId = `OI-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      await connection.query(
        `INSERT INTO order_items
         (id, order_id, product_id, grade_id, quantity, qty_kg, price_per_unit, unit_price, subtotal, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        [
          orderItemId,
          orderId,
          item.product_id,
          item.grade_id,
          item.quantity,
          item.quantity,
          item.price_per_unit,
          item.price_per_unit,
          item.subtotal
        ]
      );
    }

    // 8. Delete checked-out items from cart_items for this user
    const productIds = validatedOrderItems.map((i) => i.product_id);
    if (productIds.length > 0) {
      const placeholders = productIds.map(() => '?').join(',');
      await connection.query(
        `DELETE FROM cart_items WHERE user_id = ? AND product_id IN (${placeholders})`,
        [userId, ...productIds]
      );
    }

    // 9. Commit transaction
    await connection.commit();
    await redisClient.delCache('lapaktani_catalog').catch(() => {});

    const escrowSeal = encryptJsonPayload({
      order_id: orderId,
      invoice_number: invoiceNumber,
      buyer_id: userId,
      total_amount: totalAmount,
      order_tier: orderTier,
      timestamp: new Date().toISOString()
    });

    console.log(`[ORDER] Checkout success: ${orderId} (${invoiceNumber}) [${payment_method}] Status: ${initialPaymentStatus}`);

    let resolvedSellerTarget = validatedOrderItems[0]?.farmer_id || null;

    // 10. Unified Order Chat & Poktan Admin Notification Hook (non-blocking post-commit)
    try {
      const [adminRows] = await pool.query(
        `SELECT id, full_name FROM users
         WHERE id != ? AND (role = 'admin' OR role_id = 3)
         ORDER BY CASE WHEN email = 'admin@lapaktani.id' THEN 0 WHEN email = 'made@poktan.lapaktani.id' THEN 1 ELSE 2 END
         LIMIT 1`,
        [userId]
      );
      const poktanAdminId = adminRows.length > 0 ? adminRows[0].id : validatedOrderItems[0]?.farmer_id;
      resolvedSellerTarget = poktanAdminId || resolvedSellerTarget;

      if (poktanAdminId && poktanAdminId !== userId) {
        const itemsSummary = validatedOrderItems
          .map((i) => `${i.title} (${i.quantity} kg)`)
          .join(', ');

        let convId = null;
        const [existingOrderConvs] = await pool.query(
          `SELECT cc.id FROM chat_conversations cc
           JOIN chat_participants cp1 ON cc.id = cp1.conversation_id AND cp1.user_id = ?
           JOIN chat_participants cp2 ON cc.id = cp2.conversation_id AND cp2.user_id = ?
           WHERE cc.type = 'ORDER'
           ORDER BY cc.updated_at DESC
           LIMIT 1`,
          [userId, poktanAdminId]
        );

        if (existingOrderConvs.length > 0) {
          convId = existingOrderConvs[0].id;
          await pool.query(
            `UPDATE chat_conversations SET order_id = ?, title = ?, updated_at = NOW() WHERE id = ?`,
            [orderId, `Pesanan #${invoiceNumber}`, convId]
          );
        } else {
          convId = `conv-ord-${uuidv4().slice(0, 12)}`;
          await pool.query(
            `INSERT INTO chat_conversations (id, type, order_id, title) VALUES (?, 'ORDER', ?, ?)`,
            [convId, orderId, `Pesanan #${invoiceNumber}`]
          );
          await pool.query(
            `INSERT IGNORE INTO chat_participants (conversation_id, user_id) VALUES (?, ?), (?, ?)`,
            [convId, userId, convId, poktanAdminId]
          );
        }

        const tierLabel = orderTier === 'PARTAI_B2B' ? 'Partai B2B' : 'Retail';
        const agreeSnippet =
          orderTier === 'PARTAI_B2B' && wholesaleAgreementNote
            ? ` • Nota B2B: ${wholesaleAgreementNote}`
            : '';

        const orderMsgId = `msg-${uuidv4().slice(0, 12)}`;
        const orderMsgBody = `Pesanan Baru #${invoiceNumber} [${tierLabel}] — ${itemsSummary} @ Rp ${Number(appliedUnitPrice || 0).toLocaleString('id-ID')}/kg (Total Rp ${Number(totalAmount).toLocaleString('id-ID')}${discountSaved > 0 ? `, Hemat Rp ${Number(discountSaved).toLocaleString('id-ID')}` : ''})${agreeSnippet}`;
        const orderMsgMeta = {
          order_id: orderId,
          invoice_number: invoiceNumber,
          items_summary: itemsSummary,
          order_tier: orderTier,
          applied_unit_price: appliedUnitPrice,
          discount_saved: discountSaved,
          wholesale_agreement_accepted: Boolean(wholesaleAgreementAccepted),
          wholesale_agreement_note: wholesaleAgreementNote,
          total_amount: totalAmount,
          shipping_fee: numericShippingFee,
          delivery_address: cleanAddress,
          status: initialOrderStatus,
          escrow_encrypted_seal: escrowSeal
        };

        await pool.query(
          `INSERT INTO chat_messages (id, conversation_id, sender_id, message_type, body, metadata_json)
           VALUES (?, ?, ?, 'ORDER_CARD', ?, ?)`,
          [
            orderMsgId,
            convId,
            userId,
            orderMsgBody,
            JSON.stringify(orderMsgMeta)
          ]
        );
        await pool.query('UPDATE chat_conversations SET updated_at = NOW() WHERE id = ?', [convId]);

        try {
          chatRealtimeHub.emitNewMessage([userId, poktanAdminId], {
            id: orderMsgId,
            conversation_id: convId,
            sender_id: userId,
            sender_name: req.user?.email || 'Pembeli',
            sender_role: 'pembeli',
            message_type: 'ORDER_CARD',
            body: orderMsgBody,
            metadata: orderMsgMeta,
            created_at: new Date().toISOString()
          });
        } catch (_) {}

        await pool.query(
          `INSERT INTO notifications (id, user_id, title, message, type, reference_id, is_read)
           VALUES (?, ?, ?, ?, 'new_order', ?, 0)`,
          [
            `ntf-${uuidv4().slice(0, 12)}`,
            poktanAdminId,
            `Pesanan Baru ${invoiceNumber}`,
            `${itemsSummary} senilai Rp ${Number(totalAmount).toLocaleString('id-ID')}. Alamat: ${cleanAddress}`,
            orderId
          ]
        );
      }
    } catch (chatHookErr) {
      console.warn('[ORDER] Order chat hook notice:', chatHookErr.message);
    }

    notifyTransactionEvent({
      eventType: isSimulator ? 'ORDER_PAID' : 'ORDER_CREATED',
      orderId,
      invoiceNumber,
      buyerId: userId,
      sellerId: resolvedSellerTarget,
      totalAmount,
      status: initialOrderStatus,
      message: `Pesanan ${invoiceNumber} senilai Rp ${Number(totalAmount).toLocaleString('id-ID')} berstatus ${initialOrderStatus}.`,
    }).catch(() => {});

    return res.status(201).json({
      success: true,
      message: isSimulator 
        ? 'Transaksi berhasil diproses dengan LapakPay Simulator.' 
        : 'Pesanan berhasil dibuat. Silakan selesaikan pembayaran melalui Payment Gateway.',
      data: {
        id: orderId,
        order_id: orderId,
        invoice_number: invoiceNumber,
        total_amount: totalAmount,
        shipping_fee: numericShippingFee,
        items_subtotal: itemsSubtotal,
        order_tier: orderTier,
        applied_unit_price: appliedUnitPrice,
        discount_saved: discountSaved,
        wholesale_agreement_accepted: Boolean(wholesaleAgreementAccepted),
        wholesale_agreement_note: wholesaleAgreementNote,
        payment_method: payment_method,
        payment_status: initialPaymentStatus,
        order_status: initialOrderStatus,
        delivery_address: cleanAddress,
        courier_service: courier_service,
        wallet_balance_before: userWalletBalance,
        remaining_wallet_balance: remainingBalance,
        escrow_seal: escrowSeal,
        payment_details: paymentDetails,
        items: validatedOrderItems,
        created_at: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('[ORDER] Checkout Transaction Error Details:', {
      message: error.message,
      code: error.code,
      errno: error.errno,
      sql: error.sql,
      sqlMessage: error.sqlMessage,
      stack: error.stack
    });
    if (connection) {
      try {
        await connection.rollback();
        console.log('[ORDER] Transaction successfully rolled back due to error.');
      } catch (rollbackErr) {
        console.error('[ORDER] Error during rollback:', rollbackErr.message);
      }
    }

    return res.status(500).json({
      success: false,
      message: error.message || 'Terjadi kesalahan sistem saat memproses checkout dan pembuatan invoice.'
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

/**
 * Handle Payment Gateway Webhook / Callback (US-14)
 * Endpoint: POST /api/orders/webhook & POST /api/orders/payment/webhook
 * Signature verification (Midtrans SHA512 standard), Idempotent update, Stock restoration on cancel/expire
 */
const handlePaymentWebhook = async (req, res) => {
  const payload = req.body || {};
  console.log('[WEBHOOK] Received payment notification callback:', JSON.stringify(payload));

  const orderId = payload.order_id || payload.orderId || payload.invoice_number;
  const statusCode = String(payload.status_code || payload.statusCode || '200');
  const grossAmount = payload.gross_amount || payload.grossAmount || payload.total_amount;
  const signatureKey = payload.signature_key || req.headers['x-callback-signature'] || req.headers['x-signature'];
  const transactionStatus = String(payload.transaction_status || payload.status || 'settlement').toLowerCase();

  if (!orderId) {
    return res.status(400).json({
      success: false,
      message: 'order_id wajib disertakan dalam callback webhook.'
    });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [orderRows] = await connection.query(
      'SELECT id, user_id, buyer_id, invoice_number, total_amount, payment_status, order_status FROM orders WHERE id = ? OR invoice_number = ? LIMIT 1 FOR UPDATE',
      [orderId, orderId]
    );

    if (orderRows.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: `Pesanan dengan ID #${orderId} tidak ditemukan.`
      });
    }

    const order = orderRows[0];

    // Signature verification
    if (signatureKey && signatureKey !== 'SIMULATED_TEST_SIGNATURE') {
      const serverKey = PAYMENT_GATEWAY_SERVER_KEY;
      const amountStr = grossAmount ? Number(grossAmount).toFixed(2) : Number(order.total_amount).toFixed(2);
      const expectedMidtransSig = crypto
        .createHash('sha512')
        .update(`${order.id}${statusCode}${amountStr}${serverKey}`)
        .digest('hex');
      const expectedIntSig = crypto
        .createHash('sha512')
        .update(`${order.id}${statusCode}${Math.round(order.total_amount)}${serverKey}`)
        .digest('hex');

      const matches = signatureKey.toLowerCase() === expectedMidtransSig.toLowerCase() ||
                      signatureKey.toLowerCase() === expectedIntSig.toLowerCase();

      if (!matches && process.env.NODE_ENV === 'production') {
        await connection.rollback();
        return res.status(403).json({
          success: false,
          message: 'Verifikasi signature key gagal. Callback tidak valid.'
        });
      }
    }

    // IDEMPOTENCY CHECK:
    if (order.payment_status === 'PAID' && ['settlement', 'capture', 'success'].includes(transactionStatus)) {
      await connection.commit();
      return res.status(200).json({
        success: true,
        idempotent: true,
        message: 'Pesanan sudah berstatus PAID sebelumnya (Idempotent). Webhook diabaikan dengan aman.',
        order_id: order.id,
        invoice_number: order.invoice_number,
        payment_status: order.payment_status
      });
    }

    let newPaymentStatus = order.payment_status;
    let newOrderStatus = order.order_status;

    if (['settlement', 'capture', 'success'].includes(transactionStatus)) {
      newPaymentStatus = 'PAID';
      newOrderStatus = 'PROCESSING';
    } else if (['pending', 'waiting_payment'].includes(transactionStatus)) {
      newPaymentStatus = 'PENDING';
      newOrderStatus = 'WAITING_PAYMENT';
    } else if (['expire', 'expired', 'cancel', 'cancelled', 'deny', 'failed'].includes(transactionStatus)) {
      newPaymentStatus = transactionStatus.includes('expire') ? 'EXPIRED' : 'FAILED';
      newOrderStatus = 'CANCELLED';

      // Restore reserved stock if previous status was not already cancelled/expired
      if (order.payment_status !== 'EXPIRED' && order.payment_status !== 'CANCELLED') {
        const [items] = await connection.query(
          'SELECT product_id, quantity FROM order_items WHERE order_id = ?',
          [order.id]
        );
        for (const item of items) {
          await connection.query(
            'UPDATE products SET stock_kg = stock_kg + ? WHERE id = ?',
            [item.quantity, item.product_id]
          );
        }
        console.log(`[WEBHOOK] Stock restored for cancelled/expired order: ${order.id}`);
      }
    }

    // Update order status
    try {
      await connection.query(
        `UPDATE orders 
         SET payment_status = ?, 
             order_status = ?, 
             payment_signature = COALESCE(?, payment_signature),
             payment_payload = ?,
             updated_at = NOW() 
         WHERE id = ?`,
        [newPaymentStatus, newOrderStatus, signatureKey || null, JSON.stringify(payload), order.id]
      );
    } catch (_) {
      await connection.query(
        `UPDATE orders 
         SET payment_status = ?, 
             order_status = ?, 
             updated_at = NOW() 
         WHERE id = ?`,
        [newPaymentStatus, newOrderStatus, order.id]
      );
    }

    await connection.commit();

    if (newOrderStatus === 'CANCELLED') {
      await redisClient.delCache('lapaktani_catalog').catch(() => {});
    }

    notifyTransactionEvent({
      eventType: newPaymentStatus === 'PAID' ? 'ORDER_PAID' : (newOrderStatus === 'CANCELLED' ? 'ORDER_CANCELLED' : 'ORDER_PAYMENT_UPDATE'),
      orderId: order.id,
      invoiceNumber: order.invoice_number,
      buyerId: order.buyer_id || order.user_id || null,
      totalAmount: order.total_amount,
      status: newOrderStatus,
      message: `Pembayaran pesanan ${order.invoice_number || order.id} diperbarui: ${newPaymentStatus} (${newOrderStatus}).`,
    }).catch(() => {});

    console.log(`[WEBHOOK] Order ${order.id} status successfully updated: ${newPaymentStatus} (${newOrderStatus})`);

    return res.status(200).json({
      success: true,
      message: 'Webhook callback processed successfully.',
      data: {
        order_id: order.id,
        invoice_number: order.invoice_number,
        payment_status: newPaymentStatus,
        order_status: newOrderStatus,
        transaction_status: transactionStatus
      }
    });
  } catch (error) {
    if (connection) {
      try {
        await connection.rollback();
      } catch (_) {}
    }
    console.error('[WEBHOOK] Error processing webhook:', error.message);
    return res.status(500).json({
      success: false,
      message: error.message || 'Terjadi kesalahan sistem saat memproses webhook.'
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

/**
 * Simulate Payment Webhook (US-14 testing endpoint for demo & evaluator)
 * Endpoint: POST /api/orders/:id/simulate-payment
 */
const simulatePaymentWebhook = async (req, res) => {
  const { id } = req.params;
  const { status = 'settlement' } = req.body || {};
  req.body = {
    order_id: id,
    status_code: '200',
    transaction_status: status,
    signature_key: 'SIMULATED_TEST_SIGNATURE',
    payment_type: 'bank_transfer',
    transaction_time: new Date().toISOString()
  };
  return handlePaymentWebhook(req, res);
};

/**
 * Get real-time payment status and instructions (US-14)
 * Endpoint: GET /api/orders/:id/payment
 */
const getPaymentStatus = async (req, res) => {
  const { id } = req.params;
  try {
    const [orderRows] = await pool.query(
      `SELECT 
        o.id,
        o.invoice_number,
        o.total_amount,
        o.shipping_fee,
        o.payment_method,
        o.payment_status,
        o.order_status,
        o.delivery_address,
        o.payment_channel,
        o.payment_reference,
        o.payment_expired_at,
        o.created_at,
        o.updated_at
      FROM orders o
      WHERE o.id = ? OR o.invoice_number = ?
      LIMIT 1`,
      [id, id]
    );

    if (orderRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Pesanan tidak ditemukan.'
      });
    }

    const order = orderRows[0];
    const paymentDetails = generatePaymentDetails(order.payment_method, order.total_amount, order.id, order.invoice_number, order.payment_reference);

    return res.status(200).json({
      success: true,
      data: {
        order_id: order.id,
        invoice_number: order.invoice_number,
        payment_status: order.payment_status,
        order_status: order.order_status,
        total_amount: order.total_amount,
        payment_method: order.payment_method,
        payment_details: paymentDetails
      }
    });
  } catch (error) {
    console.error('[ORDER] Error fetching payment status:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil status pembayaran.'
    });
  }
};

/**
 * Get orders belonging to authenticated user
 * Endpoint: GET /api/orders/my-orders
 */
const getMyOrders = async (req, res) => {
  const userId = req.user ? req.user.id : null;
  if (!userId) {
    return res.status(401).json({
      success: false,
      message: 'Akses ditolak. Pengguna belum diautentikasi.'
    });
  }

  try {
    const [orderRows] = await pool.query(
      `SELECT 
        o.id,
        COALESCE(o.user_id, o.buyer_id) as user_id,
        COALESCE(o.invoice_number, o.order_code) as invoice_number,
        COALESCE(o.total_amount, o.total_payment, 0) as total_amount,
        COALESCE(o.shipping_fee, 0) as shipping_fee,
        COALESCE(o.payment_method, 'LAPAKPAY_SIMULATOR') as payment_method,
        COALESCE(o.payment_status, 'PAID') as payment_status,
        o.order_status,
        COALESCE(o.delivery_address, o.shipping_address) as delivery_address,
        o.payment_channel,
        o.payment_reference,
        o.payment_expired_at,
        o.created_at,
        COALESCE(o.updated_at, o.created_at) as updated_at
      FROM orders o
      WHERE (o.user_id = ? OR o.buyer_id = ?)
      ORDER BY o.created_at DESC`,
      [userId, userId]
    );

    if (orderRows.length === 0) {
      return res.status(200).json({
        success: true,
        count: 0,
        data: []
      });
    }

    const orderIds = orderRows.map((o) => o.id);
    const placeholders = orderIds.map(() => '?').join(',');

    const [itemRows] = await pool.query(
      `SELECT 
        oi.id,
        oi.order_id,
        oi.product_id,
        oi.grade_id,
        COALESCE(oi.quantity, oi.qty_kg, 1) as quantity,
        COALESCE(oi.price_per_unit, oi.unit_price, 0) as price_per_unit,
        oi.subtotal,
        p.title as product_title,
        p.image_url as product_image_url
      FROM order_items oi
      LEFT JOIN products p ON oi.product_id = p.id
      WHERE oi.order_id IN (${placeholders})`,
      orderIds
    );

    const itemsByOrder = new Map();
    for (const item of itemRows) {
      if (!itemsByOrder.has(item.order_id)) {
        itemsByOrder.set(item.order_id, []);
      }
      itemsByOrder.get(item.order_id).push(item);
    }

    const result = orderRows.map((order) => {
      const items = (itemsByOrder.get(order.id) || []).map((item) => ({
        ...item,
        quantity: Number(item.quantity || 1),
        price_per_unit: Number(item.price_per_unit || 0),
        subtotal: Number(item.subtotal || 0)
      }));
      return {
        ...order,
        total_amount: Number(order.total_amount || 0),
        shipping_fee: Number(order.shipping_fee || 0),
        items: items,
        payment_details: generatePaymentDetails(order.payment_method, Number(order.total_amount || 0), order.id, order.invoice_number, order.payment_reference)
      };
    });

    return res.status(200).json({
      success: true,
      count: result.length,
      data: result
    });
  } catch (error) {
    console.error('[ORDER] Error fetching user orders:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil riwayat pesanan.'
    });
  }
};

/**
 * Get order detail by ID
 * Endpoint: GET /api/orders/:id
 */
const getOrderById = async (req, res) => {
  const userId = req.user ? req.user.id : null;
  const { id } = req.params;

  if (!userId) {
    return res.status(401).json({
      success: false,
      message: 'Akses ditolak. Pengguna belum diautentikasi.'
    });
  }

  try {
    const [orderRows] = await pool.query(
      `SELECT 
        o.id,
        COALESCE(o.user_id, o.buyer_id) as user_id,
        COALESCE(o.invoice_number, o.order_code) as invoice_number,
        COALESCE(o.total_amount, o.total_payment, 0) as total_amount,
        COALESCE(o.shipping_fee, 0) as shipping_fee,
        COALESCE(o.payment_method, 'LAPAKPAY_SIMULATOR') as payment_method,
        COALESCE(o.payment_status, 'PAID') as payment_status,
        o.order_status,
        COALESCE(o.delivery_address, o.shipping_address) as delivery_address,
        o.payment_channel,
        o.payment_reference,
        o.payment_expired_at,
        o.created_at,
        COALESCE(o.updated_at, o.created_at) as updated_at,
        u.full_name as buyer_name,
        COALESCE(u.phone, '') as buyer_phone
      FROM orders o
      LEFT JOIN users u ON (o.user_id = u.id OR o.buyer_id = u.id)
      WHERE (o.id = ? OR o.invoice_number = ?)
        AND (
          o.user_id = ? OR o.buyer_id = ?
          OR EXISTS (
            SELECT 1 FROM order_items oi
            JOIN products p ON (oi.product_id = p.id OR CAST(oi.product_id AS CHAR) = CAST(p.id AS CHAR))
            WHERE oi.order_id = o.id AND (p.farmer_id = ? OR p.farmer_id = (SELECT user_id FROM farmer_profiles WHERE user_id = ? LIMIT 1))
          )
        )
      LIMIT 1`,
      [id, id, userId, userId, userId, userId]
    );

    if (orderRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Pesanan tidak ditemukan.'
      });
    }

    const order = orderRows[0];

    const [items] = await pool.query(
      `SELECT 
        oi.id,
        oi.product_id,
        oi.grade_id,
        COALESCE(oi.quantity, oi.qty_kg, 1) as quantity,
        COALESCE(oi.price_per_unit, oi.unit_price, 0) as price_per_unit,
        oi.subtotal,
        p.title as product_title,
        p.image_url as product_image_url
      FROM order_items oi
      LEFT JOIN products p ON oi.product_id = p.id
      WHERE oi.order_id = ?`,
      [order.id]
    );

    order.total_amount = Number(order.total_amount || 0);
    order.shipping_fee = Number(order.shipping_fee || 0);
    order.items = items.map((item) => ({
      ...item,
      quantity: Number(item.quantity || 1),
      price_per_unit: Number(item.price_per_unit || 0),
      subtotal: Number(item.subtotal || 0)
    }));
    order.payment_details = generatePaymentDetails(order.payment_method, order.total_amount, order.id, order.invoice_number, order.payment_reference);

    return res.status(200).json({
      success: true,
      data: order
    });
  } catch (error) {
    console.error('[ORDER] Error fetching order detail:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil rincian pesanan.'
    });
  }
};

/**
 * Get orders containing products owned by the authenticated farmer
 * Endpoint: GET /api/orders/farmer/orders
 */
const getFarmerOrders = async (req, res) => {
  const userId = req.user ? req.user.id : null;
  if (!userId) {
    return res.status(401).json({
      success: false,
      message: 'Akses ditolak. Pengguna belum diautentikasi.'
    });
  }

  try {
    const isPoktanAdmin = String(req.user?.role || '').toLowerCase() === 'admin' || Number(req.user?.role_id) === 3 || Boolean(req.user?.is_chairman);
    const whereClause = isPoktanAdmin
      ? '1=1'
      : '(p.farmer_id = ? OR p.farmer_id = (SELECT user_id FROM farmer_profiles WHERE user_id = ? LIMIT 1))';
    const queryParams = isPoktanAdmin ? [] : [userId, userId];

    const [orderRows] = await pool.query(
      `SELECT DISTINCT 
        o.id,
        COALESCE(o.invoice_number, o.order_code) as invoice_number,
        COALESCE(o.total_amount, o.total_payment, 0) as total_amount,
        COALESCE(o.shipping_fee, 0) as shipping_fee,
        COALESCE(o.payment_method, 'LAPAKPAY_SIMULATOR') as payment_method,
        COALESCE(o.payment_status, 'PAID') as payment_status,
        o.order_status,
        COALESCE(o.delivery_address, o.shipping_address) as delivery_address,
        o.created_at,
        COALESCE(o.updated_at, o.created_at) as updated_at,
        u.full_name as buyer_name,
        COALESCE(u.phone, '') as buyer_phone
      FROM orders o
      JOIN order_items oi ON o.id = oi.order_id
      JOIN products p ON (oi.product_id = p.id OR CAST(oi.product_id AS CHAR) = CAST(p.id AS CHAR))
      LEFT JOIN users u ON (o.user_id = u.id OR o.buyer_id = u.id)
      WHERE ${whereClause}
      ORDER BY o.created_at DESC`,
      queryParams
    );

    if (orderRows.length === 0) {
      return res.status(200).json({
        success: true,
        count: 0,
        data: []
      });
    }

    const orderIds = orderRows.map((o) => o.id);
    const placeholders = orderIds.map(() => '?').join(',');

    const [itemRows] = await pool.query(
      `SELECT 
        oi.id,
        oi.order_id,
        oi.product_id,
        oi.grade_id,
        COALESCE(oi.quantity, oi.qty_kg, 1) as quantity,
        COALESCE(oi.price_per_unit, oi.unit_price, 0) as price_per_unit,
        oi.subtotal,
        p.title as product_title,
        p.image_url as product_image_url
      FROM order_items oi
      LEFT JOIN products p ON (oi.product_id = p.id OR CAST(oi.product_id AS CHAR) = CAST(p.id AS CHAR))
      WHERE oi.order_id IN (${placeholders})`,
      orderIds
    );

    const itemsByOrder = new Map();
    for (const item of itemRows) {
      if (!itemsByOrder.has(item.order_id)) {
        itemsByOrder.set(item.order_id, []);
      }
      itemsByOrder.get(item.order_id).push(item);
    }

    const result = orderRows.map((order) => {
      const items = (itemsByOrder.get(order.id) || []).map((item) => ({
        ...item,
        quantity: Number(item.quantity || 1),
        price_per_unit: Number(item.price_per_unit || 0),
        subtotal: Number(item.subtotal || 0)
      }));
      return {
        ...order,
        total_amount: Number(order.total_amount || 0),
        shipping_fee: Number(order.shipping_fee || 0),
        items: items,
        payment_details: generatePaymentDetails(order.payment_method, Number(order.total_amount || 0), order.id, order.invoice_number)
      };
    });

    return res.status(200).json({
      success: true,
      count: result.length,
      data: result
    });
  } catch (error) {
    console.error('[ORDER] Error fetching farmer orders:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil daftar pesanan petani.'
    });
  }
};

/**
 * Update order status (Farmer harvest / courier dispatch / delivery confirmation)
 * Endpoint: PUT /api/orders/:id/status
 */
const updateOrderStatus = async (req, res) => {
  const userId = req.user ? req.user.id : null;
  const { id } = req.params;
  const { status, order_status } = req.body || {};
  const requestedStatus = (status || order_status || '').toUpperCase();

  if (!userId) {
    return res.status(401).json({
      success: false,
      message: 'Akses ditolak. Pengguna belum diautentikasi.'
    });
  }

  // Allowed transitions
  const validStatuses = ['WAITING_PAYMENT', 'PROCESSING', 'NEED_HARVEST', 'SHIPPED', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED', 'PARTIALLY_FULFILLED', 'CANCELLED'];
  if (!requestedStatus || !validStatuses.includes(requestedStatus)) {
    return res.status(400).json({
      success: false,
      message: `Status pesanan tidak valid: "${requestedStatus}". Status yang diizinkan: ${validStatuses.join(', ')}`
    });
  }

  try {
    const [existing] = await pool.query(
      `SELECT o.id, o.user_id, o.buyer_id, o.order_status, o.payment_status, o.total_amount, o.invoice_number, o.payment_method
       FROM orders o
       WHERE (o.id = ? OR o.invoice_number = ?)
         AND (
           o.user_id = ? OR o.buyer_id = ?
           OR EXISTS (
             SELECT 1 FROM order_items oi
             JOIN products p ON (oi.product_id = p.id OR CAST(oi.product_id AS CHAR) = CAST(p.id AS CHAR))
             WHERE oi.order_id = o.id AND (p.farmer_id = ? OR p.farmer_id = (SELECT user_id FROM farmer_profiles WHERE user_id = ? LIMIT 1))
           )
         )
       LIMIT 1`,
      [id, id, userId, userId, userId, userId]
    );

    if (existing.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Pesanan tidak ditemukan atau Anda tidak memiliki hak akses.'
      });
    }

    const order = existing[0];

    // Escrow protection: only buyer can confirm order completion
    if (requestedStatus === 'COMPLETED') {
      const buyerId = order.buyer_id || order.user_id;
      if (String(userId) !== String(buyerId)) {
        return res.status(403).json({
          success: false,
          message: 'Hanya pembeli yang berhak mengonfirmasi penyelesaian pesanan (pesanan diterima).'
        });
      }
    }

    await pool.query(
      'UPDATE orders SET order_status = ?, updated_at = NOW() WHERE (id = ? OR invoice_number = ?)',
      [requestedStatus, order.id, order.id]
    );

    const txEventType =
      requestedStatus === 'SHIPPED' || requestedStatus === 'IN_TRANSIT'
        ? 'ORDER_SHIPPED'
        : requestedStatus === 'COMPLETED'
          ? 'ORDER_COMPLETED'
          : requestedStatus === 'CANCELLED'
            ? 'ORDER_CANCELLED'
            : 'ORDER_STATUS_UPDATED';

    notifyTransactionEvent({
      eventType: txEventType,
      orderId: order.id,
      invoiceNumber: order.invoice_number,
      buyerId: order.buyer_id || order.user_id || null,
      sellerId: userId,
      totalAmount: order.total_amount,
      status: requestedStatus,
      message: `Status pesanan ${order.invoice_number || order.id} berubah menjadi ${requestedStatus}.`,
    }).catch(() => {});

    console.log(`[ORDER] Order ${order.id} status transitioned from ${order.order_status} to ${requestedStatus} by user: ${userId}`);

    return res.status(200).json({
      success: true,
      message: 'Status pesanan berhasil diperbarui',
      order_status: requestedStatus,
      data: {
        id: order.id,
        invoice_number: order.invoice_number,
        previous_status: order.order_status,
        order_status: requestedStatus,
        updated_at: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('[ORDER] Error updating order status:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Gagal memperbarui status pesanan.'
    });
  }
};

/**
 * Cancel paid/pending order with Capped Hybrid Refund Fee
 * Endpoint: POST /api/orders/:id/cancel-with-refund
 */
const cancelOrderWithRefund = async (req, res) => {
  const userId = req.user ? req.user.id : null;
  const { id } = req.params;
  const { cancelled_by = 'BUYER', reason = 'Pembatalan pesanan oleh pembeli' } = req.body || {};

  if (!userId) {
    return res.status(401).json({ success: false, message: 'Akses ditolak. Token tidak valid.' });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [orders] = await connection.query(
      'SELECT * FROM orders WHERE (id = ? OR invoice_number = ?) LIMIT 1 FOR UPDATE',
      [id, id]
    );
    if (orders.length === 0) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: 'Pesanan tidak ditemukan.' });
    }

    const order = orders[0];
    if (String(order.order_status).toUpperCase() === 'CANCELLED') {
      await connection.rollback();
      return res.status(409).json({ success: false, message: 'Pesanan ini sudah dibatalkan sebelumnya.' });
    }

    const buyerId = order.buyer_id || order.user_id;
    const isBuyer = String(buyerId) === String(userId);
    const callerRole = String(req.user?.role || '').toLowerCase();
    const callerRoleId = Number(req.user?.role_id || 0);
    const [sellerRows] = await connection.query(
      `SELECT 1 FROM order_items oi
       JOIN products p ON (oi.product_id = p.id OR CAST(oi.product_id AS CHAR) = CAST(p.id AS CHAR))
       WHERE oi.order_id = ? AND p.farmer_id = ? LIMIT 1`,
      [order.id, userId]
    );
    const isSellerOrAdmin =
      sellerRows.length > 0 ||
      ['admin', 'superadmin'].includes(callerRole) ||
      callerRoleId === 3 ||
      callerRoleId === 6;

    if (!isBuyer && !isSellerOrAdmin) {
      await connection.rollback();
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak. Anda tidak memiliki hak untuk membatalkan pesanan ini.'
      });
    }

    const requestedActor = req.body?.cancelled_by ? String(req.body.cancelled_by).toUpperCase() : null;
    const actor = (requestedActor === 'SELLER' || (!requestedActor && !isBuyer)) && isSellerOrAdmin ? 'SELLER' : 'BUYER';

    const grossAmount = Number(order.total_amount || order.total_payment || 0);
    const refundInfo = calculateHybridRefundFee(grossAmount, actor);

    // Restore product stock
    const [items] = await connection.query('SELECT product_id, quantity FROM order_items WHERE order_id = ?', [order.id]);
    for (const item of items) {
      await connection.query('UPDATE products SET stock_kg = stock_kg + ? WHERE id = ?', [
        Number(item.quantity || 0),
        item.product_id,
      ]);
    }

    // Credit refunded amount back to buyer wallet if previously paid
    if (String(order.payment_status).toUpperCase() === 'PAID' && buyerId && refundInfo.refundedAmount > 0) {
      await connection.query(
        'UPDATE user_profiles SET wallet_balance = COALESCE(wallet_balance, 0) + ? WHERE user_id = ? OR id = ?',
        [refundInfo.refundedAmount, buyerId, buyerId]
      ).catch(() => {});
    }

    await connection.query(
      "UPDATE orders SET order_status = 'CANCELLED', payment_status = 'REFUNDED', updated_at = NOW() WHERE id = ?",
      [order.id]
    );

    const ledgerId = await recordPlatformFeeLedger(connection, {
      refId: order.id,
      refType: 'ORDER',
      userId,
      cancelledBy: refundInfo.cancelledBy,
      grossAmount: refundInfo.grossAmount,
      feeCharged: refundInfo.feeCharged,
      refundedAmount: refundInfo.refundedAmount,
      reason,
    });

    await connection.commit();
    await redisClient.delCache('lapaktani_catalog').catch(() => {});

    notifyTransactionEvent({
      eventType: 'ORDER_CANCELLED',
      orderId: order.id,
      invoiceNumber: order.invoice_number,
      buyerId,
      sellerId: userId,
      totalAmount: refundInfo.refundedAmount,
      status: 'CANCELLED',
      message: `Pesanan ${order.invoice_number || order.id} dibatalkan (${refundInfo.cancelledBy}). Potongan biaya aplikasi: Rp ${refundInfo.feeCharged.toLocaleString('id-ID')}. Dana kembali: Rp ${refundInfo.refundedAmount.toLocaleString('id-ID')}.`,
    }).catch(() => {});

    return res.status(200).json({
      success: true,
      message: `Pesanan dibatalkan. Dana dikembalikan Rp ${refundInfo.refundedAmount.toLocaleString('id-ID')} (Biaya aplikasi: Rp ${refundInfo.feeCharged.toLocaleString('id-ID')}).`,
      data: {
        ledger_id: ledgerId,
        order_id: order.id,
        invoice_number: order.invoice_number,
        order_status: 'CANCELLED',
        payment_status: 'REFUNDED',
        cancelled_by: refundInfo.cancelledBy,
        gross_amount: refundInfo.grossAmount,
        fee_charged: refundInfo.feeCharged,
        refunded_amount: refundInfo.refundedAmount,
        fee_formula: refundInfo.feeFormula,
      },
    });
  } catch (error) {
    if (connection) await connection.rollback().catch(() => {});
    console.error('[ORDER] cancelOrderWithRefund error:', error.message);
    return res.status(500).json({ success: false, message: 'Gagal memproses pembatalan dan refund pesanan.' });
  } finally {
    if (connection) connection.release();
  }
};

module.exports = {
  checkoutOrder,
  handlePaymentWebhook,
  simulatePaymentWebhook,
  getPaymentStatus,
  getMyOrders,
  getFarmerOrders,
  updateOrderStatus,
  getOrderById,
  cancelOrderWithRefund
};
