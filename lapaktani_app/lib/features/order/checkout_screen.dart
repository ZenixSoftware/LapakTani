/*
 * ============================================================================
 * LAPAKTANI MOBILE APP - [US-14, US-16] CHECKOUT & PAYMENT INSTRUCTION FLOW
 * ============================================================================
 * Module       : Features / Orders & Checkout Flow
 * User Stories : [US-14] Checkout Pemesanan Komoditas & Invoice Snapshot
 *                [US-16] Pemilihan Metode Pembayaran & Pelacakan Logistik
 * Author       : Moch. Ilham Abdul Aziz (MochIlham05 - 3125522014)
 * Architecture : Flutter Interactive Checkout, Multi-Channel Payment Integration
 * ============================================================================
 */

import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:lucide_icons/lucide_icons.dart';
import '../../core/services/api_service.dart';
import '../../core/theme/app_colors.dart';
import '../cart/cart_screen.dart';
import '../chat/screens/chat_room_screen.dart';
import '../chat/services/chat_service.dart';
import 'order_success_screen.dart';
import 'payment_method_selection_screen.dart';
import 'payment_instruction_screen.dart';

class CheckoutScreen extends StatefulWidget {
  final List<CartItemModel>? cartItems;
  final bool protectionActive;

  const CheckoutScreen({
    super.key,
    this.cartItems,
    this.protectionActive = true,
  });

  @override
  State<CheckoutScreen> createState() => _CheckoutScreenState();
}

class _CheckoutScreenState extends State<CheckoutScreen> {
  static const Color _tokopediaGreen = AppColors.primary;
  static const Color _bgCanvas = AppColors.background;

  String _recipientName = 'Budi Santoso';
  String _recipientPhone = '081234567890';
  String _deliveryAddress = 'Jl. Maribaya No. 42, Lembang, Kab. Bandung Barat, 40391';
  String _pinpointNote = 'Titik jemput akurat: Depan Pos Kamling RT 03';

  int _selectedLogisticsIndex = 0;
  String _selectedPaymentMethod = 'LapakPay (Simulasi)';
  String _selectedPaymentCode = 'LAPAKPAY_SIMULATOR';
  bool _useCoins = true;
  bool _isSubmitting = false;
  late bool _protectionActive;
  bool _wholesaleAgreementAccepted = true;
  final TextEditingController _wholesaleNoteCtrl = TextEditingController(
    text: 'Pembeli & Penjual menyepakati kuantitas Partai (B2B), harga grosir per kg, serta protokol kirim segar.',
  );

  late List<CartItemModel> _items;

  bool get _isPartaiCheckout => _items.any(
        (i) => i.badgeText.toUpperCase().contains('PARTAI') || i.quantity >= 25,
      );

  @override
  void dispose() {
    _wholesaleNoteCtrl.dispose();
    super.dispose();
  }

  @override
  void initState() {
    super.initState();
    _protectionActive = widget.protectionActive;
    if (widget.cartItems != null && widget.cartItems!.isNotEmpty) {
      _items = List.from(widget.cartItems!);
    } else {
      _items = [];
    }
  }

  int get _itemsSubtotal => _items.fold(0, (sum, i) => sum + (i.price * i.quantity));

  int get _shippingCost => _selectedLogisticsIndex == 0 ? 0 : 8000;
  int get _shippingOriginalCost => _selectedLogisticsIndex == 0 ? 10000 : 15000;
  int get _shippingDiscount => _shippingOriginalCost - _shippingCost;
  int get _shoppingDiscount => 5000;
  int get _harvestProtectionFee => _protectionActive ? 1000 : 0;
  int get _serviceFee => 1000;
  int get _coinDiscount => _useCoins ? 350 : 0;

  int get _totalBilling {
    final raw = _itemsSubtotal + _shippingCost - _shoppingDiscount + _harvestProtectionFee + _serviceFee - _coinDiscount;
    return raw > 0 ? raw : 0;
  }

  String _formatRupiah(int amount) {
    final s = amount.toString();
    final buffer = StringBuffer();
    for (int i = 0; i < s.length; i++) {
      if (i > 0 && (s.length - i) % 3 == 0) {
        buffer.write('.');
      }
      buffer.write(s[i]);
    }
    return 'Rp${buffer.toString()}';
  }

  void _showChangeAddressModal() {
    final nameCtrl = TextEditingController(text: _recipientName);
    final phoneCtrl = TextEditingController(text: _recipientPhone);
    final addrCtrl = TextEditingController(text: _deliveryAddress);
    final noteCtrl = TextEditingController(text: _pinpointNote);

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) {
        return SafeArea(
          top: false,
          child: Padding(
            padding: EdgeInsets.only(
              bottom: MediaQuery.viewInsetsOf(ctx).bottom,
              top: 20,
              left: 20,
              right: 20,
            ),
            child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      'Ubah Alamat Pengiriman',
                      style: GoogleFonts.inter(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                        color: AppColors.neutral,
                      ),
                    ),
                    IconButton(
                      icon: const Icon(LucideIcons.x, size: 20),
                      onPressed: () => Navigator.pop(ctx),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                _buildModalTextField('Nama Penerima', nameCtrl),
                const SizedBox(height: 10),
                _buildModalTextField('No. Handphone', phoneCtrl, keyboardType: TextInputType.phone),
                const SizedBox(height: 10),
                _buildModalTextField('Alamat Lengkap', addrCtrl, maxLines: 2),
                const SizedBox(height: 10),
                _buildModalTextField('Catatan Titik Jemput', noteCtrl),
                const SizedBox(height: 18),
                SizedBox(
                  width: double.infinity,
                  height: 44,
                  child: ElevatedButton(
                    onPressed: () {
                      setState(() {
                        _recipientName = nameCtrl.text.trim();
                        _recipientPhone = phoneCtrl.text.trim();
                        _deliveryAddress = addrCtrl.text.trim();
                        _pinpointNote = noteCtrl.text.trim();
                      });
                      Navigator.pop(ctx);
                    },
                    style: ElevatedButton.styleFrom(
                      backgroundColor: _tokopediaGreen,
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                    child: Text('Simpan Alamat', style: GoogleFonts.inter(fontWeight: FontWeight.w700)),
                  ),
                ),
                const SizedBox(height: 20),
              ],
            ),
          ),
          ),
        );
      },
    );
  }

  Widget _buildModalTextField(String label, TextEditingController ctrl, {int maxLines = 1, TextInputType? keyboardType}) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: GoogleFonts.inter(fontSize: 11.5, fontWeight: FontWeight.w600, color: AppColors.neutralMuted),
        ),
        const SizedBox(height: 4),
        TextField(
          controller: ctrl,
          maxLines: maxLines,
          keyboardType: keyboardType,
          style: GoogleFonts.inter(fontSize: 13, color: AppColors.neutral),
          decoration: InputDecoration(
            isDense: true,
            filled: true,
            fillColor: AppColors.surfaceCanvas,
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(8),
              borderSide: const BorderSide(color: AppColors.neutralBorder),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(8),
              borderSide: const BorderSide(color: _tokopediaGreen, width: 1.5),
            ),
            contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          ),
        ),
      ],
    );
  }

  Future<void> _handleCreateOrder() async {
    if (_isSubmitting) return;
    if (_items.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Tidak ada produk untuk dicheckout.'),
          backgroundColor: AppColors.error,
          behavior: SnackBarBehavior.floating,
        ),
      );
      return;
    }
    setState(() => _isSubmitting = true);

    try {
      final checkoutPayload = _items.map((i) => {
        'product_id': i.productId,
        'cart_item_id': i.id,
        'grade_id': i.badgeText,
        'quantity': i.quantity,
        'price_per_unit': i.price,
      }).toList();

      // Backend Checkout API with MySQL ACID transaction & payment gateway support
      if (_isPartaiCheckout && !_wholesaleAgreementAccepted) {
        setState(() => _isSubmitting = false);
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Harap setujui Nota Kesepakatan Pembelian Partai (B2B).'),
            backgroundColor: AppColors.error,
          ),
        );
        return;
      }

      final backendResult = await ApiService().createCheckoutOrder(
        items: checkoutPayload,
        deliveryAddress: _deliveryAddress,
        shippingFee: _shippingCost,
        courierService: _selectedLogisticsIndex == 0 ? 'Kurir Pendingin Mitra' : 'Kargo Agribisnis Dingin',
        paymentMethod: _selectedPaymentCode,
        wholesaleAgreementAccepted: _isPartaiCheckout ? _wholesaleAgreementAccepted : null,
        wholesaleAgreementNote: _isPartaiCheckout ? _wholesaleNoteCtrl.text.trim() : null,
      );

      if (backendResult == null) {
        throw Exception('Respon server tidak valid saat memproses pesanan.');
      }

      // Rely exclusively on server response data
      final serverOrderId = (backendResult['order_id'] ?? backendResult['id'] ?? '').toString();
      final serverInvoiceNumber = (backendResult['invoice_number'] ?? '').toString();
      final serverTotalAmount =
          double.tryParse('${backendResult['total_amount'] ?? ''}')?.round() ??
              _totalBilling;
      final serverShippingFee =
          double.tryParse('${backendResult['shipping_fee'] ?? ''}')?.round() ??
              _shippingCost;
      final serverDeliveryAddress = (backendResult['delivery_address'] ?? _deliveryAddress).toString();
      final serverPaymentMethod = (backendResult['payment_method'] ?? _selectedPaymentMethod).toString();
      final serverPaymentStatus = (backendResult['payment_status'] ?? '').toString().toUpperCase();
      final paymentDetails = backendResult['payment_details'] as Map<String, dynamic>?;
      final serverItems = backendResult['items'] as List<dynamic>?;
      final serverCreatedAtStr = backendResult['created_at']?.toString();
      final serverCreatedAt = serverCreatedAtStr != null ? DateTime.tryParse(serverCreatedAtStr) : null;

      // Remove checked-out items from cart (silently ignore if database auto-cleanup already deleted them)
      try {
        for (final item in _items) {
          try {
            await ApiService().removeCartItem(item.id);
          } catch (_) {}
        }
      } catch (_) {}

      if (mounted) {
        if (serverPaymentStatus == 'PENDING' || serverPaymentStatus == 'WAITING_PAYMENT') {
          String paymentRef = '';
          String paymentChannel = (paymentDetails?['payment_channel'] ?? _selectedPaymentCode).toString();
          String channelName = (paymentDetails?['channel_name'] ?? _selectedPaymentMethod).toString();
          final expiredAtStr = paymentDetails?['payment_expired_at']?.toString();
          DateTime? expiredAt = expiredAtStr != null ? DateTime.tryParse(expiredAtStr) : null;
          String? qrUrl;
          String? billCode;
          String? deepLink;

          // Wire Midtrans Core API Charge for Virtual Account and QRIS
          if (_selectedPaymentCode != 'LAPAKPAY_SIMULATOR') {
            String paymentType = 'bank_transfer';
            String? bank;
            final codeUpper = _selectedPaymentCode.toUpperCase();
            if (codeUpper.contains('BCA')) {
              bank = 'bca';
            } else if (codeUpper.contains('BNI')) {
              bank = 'bni';
            } else if (codeUpper.contains('BRI')) {
              bank = 'bri';
            } else if (codeUpper.contains('MANDIRI')) {
              bank = 'mandiri';
            } else if (codeUpper.contains('QRIS') || codeUpper.contains('GOPAY')) {
              paymentType = 'qris';
              bank = null;
            }

            final chargeResult = await ApiService().chargeMidtrans(
              orderId: serverOrderId,
              amount: serverTotalAmount.toDouble(),
              paymentType: paymentType,
              bank: bank,
            );

            if (chargeResult == null) {
              setState(() => _isSubmitting = false);
              if (!mounted) return;
              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(
                  content: Text('Gagal memproses pembayaran via Midtrans. Silakan coba kembali.'),
                  backgroundColor: AppColors.error,
                  behavior: SnackBarBehavior.floating,
                ),
              );
              return;
            }

            final realVa = chargeResult['va_number']?.toString();
            final realQr = chargeResult['qr_url']?.toString();

            // Verify response['va_number'] (or qr_url for QRIS) exists
            if (paymentType == 'bank_transfer') {
              if (realVa == null || realVa.isEmpty) {
                setState(() => _isSubmitting = false);
                if (!mounted) return;
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(
                    content: Text('Nomor Virtual Account tidak berhasil diterbitkan oleh Midtrans.'),
                    backgroundColor: AppColors.error,
                    behavior: SnackBarBehavior.floating,
                  ),
                );
                return;
              }
              paymentRef = realVa;
            } else if (paymentType == 'qris') {
              if ((realQr == null || realQr.isEmpty) && (realVa == null || realVa.isEmpty)) {
                setState(() => _isSubmitting = false);
                if (!mounted) return;
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(
                    content: Text('QR Code QRIS tidak berhasil diterbitkan oleh Midtrans.'),
                    backgroundColor: AppColors.error,
                    behavior: SnackBarBehavior.floating,
                  ),
                );
                return;
              }
              paymentRef = (realVa != null && realVa.isNotEmpty) ? realVa : (realQr ?? serverInvoiceNumber);
              qrUrl = realQr;
            } else {
              paymentRef = realVa ?? realQr ?? serverInvoiceNumber;
            }

            billCode = chargeResult['bill_code']?.toString();
            deepLink = chargeResult['deep_link']?.toString();
            final expStr = chargeResult['expiry_time']?.toString();
            if (expStr != null) {
              expiredAt = DateTime.tryParse(expStr) ?? expiredAt;
            }
            paymentChannel = (chargeResult['payment_type'] ?? _selectedPaymentCode).toString();
            channelName = _selectedPaymentMethod;
          } else {
            paymentRef = (paymentDetails?['payment_reference'] ?? serverInvoiceNumber).toString();
          }

          if (!mounted) return;

          Navigator.pushReplacement(
            context,
            MaterialPageRoute(
              builder: (_) => PaymentInstructionScreen(
                orderId: serverOrderId,
                invoiceNumber: serverInvoiceNumber,
                totalAmount: serverTotalAmount,
                shippingFee: serverShippingFee,
                paymentChannel: paymentChannel,
                channelName: channelName,
                paymentReference: paymentRef,
                deliveryAddress: serverDeliveryAddress,
                recipientName: _recipientName,
                items: serverItems,
                expiredAt: expiredAt,
                qrUrl: qrUrl,
                billCode: billCode,
                deepLink: deepLink,
              ),
            ),
          );
        } else {
          Navigator.pushReplacement(
            context,
            MaterialPageRoute(
              builder: (_) => OrderSuccessScreen(
                orderId: serverOrderId,
                invoiceNumber: serverInvoiceNumber,
                totalAmount: serverTotalAmount,
                shippingFee: serverShippingFee,
                paymentMethod: '$serverPaymentMethod (Terverifikasi)',
                deliveryAddress: serverDeliveryAddress,
                recipientName: _recipientName,
                items: serverItems ??
                    _items.map((i) => {
                          'title': i.title,
                          'quantity': i.quantity,
                          'unit': i.unit,
                          'price_per_unit': i.price,
                          'subtotal': i.price * i.quantity,
                        }).toList(),
                createdAt: serverCreatedAt ?? DateTime.now(),
              ),
            ),
          );
        }
      }
    } catch (e) {
      if (mounted) {
        final errorMsg = e.toString().replaceFirst('Exception: ', '');
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(errorMsg),
            backgroundColor: AppColors.error,
            behavior: SnackBarBehavior.floating,
            duration: const Duration(seconds: 4),
          ),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _isSubmitting = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: _bgCanvas,
      body: SafeArea(
        child: Column(
          children: [
            _buildHeader(),
            _buildStepIndicator(),
            Expanded(
              child: SingleChildScrollView(
                child: Column(
                  children: [
                    _buildAddressCard(),
                    _buildOrderDetailsCard(),
                    _buildLogisticsSelectorCard(),
                    _buildVouchersAndBenefitsCard(),
                    _buildPaymentMethodCard(),
                    _buildHarvestProtectionCard(),
                    _buildCostBreakdownCard(),
                    const SizedBox(height: 24),
                  ],
                ),
              ),
            ),
            _buildStickyBottomBar(),
          ],
        ),
      ),
    );
  }

  Widget _buildHeader() {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border(bottom: BorderSide(color: AppColors.border, width: 1)),
      ),
      child: Row(
        children: [
          InkWell(
            onTap: () => Navigator.pop(context),
            borderRadius: BorderRadius.circular(8),
            child: const Padding(
              padding: EdgeInsets.all(4),
              child: Icon(LucideIcons.arrowLeft, size: 20, color: AppColors.neutral),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Flexible(
                  child: Text(
                    'Pengiriman & Pembayaran',
                    style: GoogleFonts.inter(
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                      color: AppColors.neutral,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                const SizedBox(width: 6),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                  decoration: BoxDecoration(
                    color: AppColors.primaryTint,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: AppColors.primaryBorder),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(LucideIcons.shieldCheck, size: 11, color: AppColors.primary),
                      const SizedBox(width: 3),
                      Text(
                        'Aman',
                        style: GoogleFonts.inter(
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                          color: AppColors.primaryDark,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 6),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              IconButton(
                visualDensity: VisualDensity.compact,
                padding: const EdgeInsets.all(4),
                constraints: const BoxConstraints(),
                icon: const Icon(LucideIcons.share2, size: 18, color: AppColors.neutralMuted),
                onPressed: () {},
              ),
              const SizedBox(width: 8),
              IconButton(
                visualDensity: VisualDensity.compact,
                padding: const EdgeInsets.all(4),
                constraints: const BoxConstraints(),
                icon: const Icon(LucideIcons.bell, size: 18, color: AppColors.neutralMuted),
                onPressed: () {},
              ),
              const SizedBox(width: 8),
              Container(
                width: 26,
                height: 26,
                decoration: const BoxDecoration(
                  color: _tokopediaGreen,
                  shape: BoxShape.circle,
                ),
                alignment: Alignment.center,
                child: Text(
                  'B',
                  style: GoogleFonts.inter(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    color: Colors.white,
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildStepIndicator() {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border(bottom: BorderSide(color: AppColors.surfaceCanvas)),
      ),
      child: Row(
        children: [
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 18,
                height: 18,
                decoration: const BoxDecoration(color: _tokopediaGreen, shape: BoxShape.circle),
                alignment: Alignment.center,
                child: Text('1', style: GoogleFonts.inter(fontSize: 10, fontWeight: FontWeight.w700, color: Colors.white)),
              ),
              const SizedBox(width: 4),
              Text(
                'Pengiriman',
                style: GoogleFonts.inter(fontSize: 11, fontWeight: FontWeight.w700, color: _tokopediaGreen),
              ),
            ],
          ),
          Expanded(
            child: Container(
              margin: const EdgeInsets.symmetric(horizontal: 8),
              height: 2,
              color: _tokopediaGreen,
            ),
          ),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 18,
                height: 18,
                decoration: const BoxDecoration(color: _tokopediaGreen, shape: BoxShape.circle),
                alignment: Alignment.center,
                child: Text('2', style: GoogleFonts.inter(fontSize: 10, fontWeight: FontWeight.w700, color: Colors.white)),
              ),
              const SizedBox(width: 4),
              Text(
                'Pembayaran',
                style: GoogleFonts.inter(fontSize: 11, fontWeight: FontWeight.w700, color: _tokopediaGreen),
              ),
            ],
          ),
          Expanded(
            child: Container(
              margin: const EdgeInsets.symmetric(horizontal: 8),
              height: 2,
              color: AppColors.border,
            ),
          ),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 18,
                height: 18,
                decoration: const BoxDecoration(color: AppColors.surfaceCanvas, shape: BoxShape.circle),
                alignment: Alignment.center,
                child: Text('3', style: GoogleFonts.inter(fontSize: 10, fontWeight: FontWeight.w600, color: AppColors.neutralSubtle)),
              ),
              const SizedBox(width: 4),
              Text(
                'Selesai',
                style: GoogleFonts.inter(fontSize: 11, fontWeight: FontWeight.w500, color: AppColors.neutralSubtle),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildAddressCard() {
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.all(14),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border.symmetric(horizontal: BorderSide(color: AppColors.surfaceCanvas)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Row(
                  children: [
                    const Icon(LucideIcons.mapPin, size: 15, color: _tokopediaGreen),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(
                        'Alamat Pengiriman',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.inter(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w700,
                          color: AppColors.neutral,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              InkWell(
                onTap: _showChangeAddressModal,
                child: Text(
                  'Ganti Alamat',
                  style: GoogleFonts.inter(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w700,
                    color: _tokopediaGreen,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Container(
            padding: const EdgeInsets.only(left: 10),
            decoration: const BoxDecoration(
              border: Border(left: BorderSide(color: _tokopediaGreen, width: 2.5)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    Text(
                      _recipientName,
                      style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.neutral),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                      decoration: BoxDecoration(
                        color: AppColors.primaryTint,
                        borderRadius: BorderRadius.circular(4),
                      ),
                      child: Text(
                        'Rumah',
                        style: GoogleFonts.inter(fontSize: 9.5, fontWeight: FontWeight.w700, color: AppColors.primaryDark),
                      ),
                    ),
                    Text(
                      _recipientPhone,
                      style: GoogleFonts.inter(fontSize: 11, color: AppColors.neutralMuted),
                    ),
                  ],
                ),
                const SizedBox(height: 3),
                Text(
                  _deliveryAddress,
                  style: GoogleFonts.inter(fontSize: 11.5, color: AppColors.neutral, height: 1.3),
                ),
                const SizedBox(height: 4),
                Row(
                  children: [
                    const Icon(LucideIcons.crosshair, size: 11, color: _tokopediaGreen),
                    const SizedBox(width: 4),
                    Expanded(
                      child: Text(
                        _pinpointNote,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.inter(fontSize: 10.5, color: AppColors.neutralMuted),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildOrderDetailsCard() {
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.all(14),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border.symmetric(horizontal: BorderSide(color: AppColors.surfaceCanvas)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Row(
                  children: [
                    Container(
                      width: 28,
                      height: 28,
                      decoration: const BoxDecoration(
                        color: AppColors.primaryTint,
                        shape: BoxShape.circle,
                      ),
                      child: const Icon(LucideIcons.sprout, size: 14, color: _tokopediaGreen),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Flexible(
                                child: Text(
                                  'Kebun Manik Sari (Pak Wayan)',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.neutral),
                                ),
                              ),
                              const SizedBox(width: 4),
                              const Icon(LucideIcons.checkCircle2, size: 11, color: _tokopediaGreen),
                            ],
                          ),
                          Text(
                            'Lembang, Jawa Barat • Panen Subuh 04:30 WIB',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.inter(fontSize: 9.5, color: AppColors.neutralMuted),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Row(
                children: [
                  OutlinedButton.icon(
                    onPressed: () async {
                      try {
                        final firstPid =
                            _items.isNotEmpty ? _items.first.productId : 'CHECKOUT';
                        final conv = await ChatService().openDirectConversation(
                          targetRole: 'admin',
                          orderId: 'PRE-$firstPid',
                          title: 'Chat Penjual • $_recipientName',
                          initialMessage:
                              'Halo Penjual, saya ingin menanyakan detail pesanan sebelum pembayaran.',
                        );
                        if (!mounted) return;
                        await Navigator.push(
                          context,
                          MaterialPageRoute(
                            builder: (_) => ChatRoomScreen(conversation: conv),
                          ),
                        );
                      } catch (e) {
                        if (!mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text('Gagal membuka chat penjual: $e'),
                            backgroundColor: AppColors.error,
                          ),
                        );
                      }
                    },
                    icon: const Icon(LucideIcons.messageSquare, size: 12),
                    label: Text(
                      'Chat Penjual',
                      style: GoogleFonts.inter(
                        fontSize: 10,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: _tokopediaGreen,
                      side: const BorderSide(color: AppColors.primaryBorder),
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                      minimumSize: Size.zero,
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(10),
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 12),
          const Divider(height: 1, color: AppColors.surfaceCanvas),
          const SizedBox(height: 10),
          ..._items.map((item) {
            return Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Row(
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(8),
                    child: Container(
                      width: 48,
                      height: 48,
                      color: AppColors.surfaceCanvas,
                      child: Image.network(
                        item.imageUrl.startsWith('http')
                            ? item.imageUrl
                            : '${ApiService.baseUrl.replaceAll('/api', '')}/${item.imageUrl.startsWith('/') ? item.imageUrl.substring(1) : item.imageUrl}',
                        fit: BoxFit.cover,
                        errorBuilder: (context, error, stackTrace) => const Icon(LucideIcons.image, size: 18, color: AppColors.neutralBorder),
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          item.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.neutral),
                        ),
                        Text(
                          item.unit,
                          style: GoogleFonts.inter(fontSize: 10.5, color: AppColors.neutralMuted),
                        ),
                        Text(
                          _formatRupiah(item.price),
                          style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.neutral),
                        ),
                      ],
                    ),
                  ),
                  Text(
                    '${item.quantity}x',
                    style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.neutralMuted),
                  ),
                ],
              ),
            );
          }),
          const Divider(height: 1, color: AppColors.surfaceCanvas),
          const SizedBox(height: 8),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Text(
                  'Subtotal Pesanan (${_items.length} Barang)',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.inter(fontSize: 11.5, color: AppColors.neutralMuted),
                ),
              ),
              const SizedBox(width: 8),
              Text(
                _formatRupiah(_itemsSubtotal),
                style: GoogleFonts.inter(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.neutral),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildLogisticsSelectorCard() {
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.all(14),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border.symmetric(horizontal: BorderSide(color: AppColors.surfaceCanvas)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Pilih Pengiriman LapakTani',
            style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.neutralMuted),
          ),
          const SizedBox(height: 8),
          _buildLogisticsOption(
            index: 0,
            title: 'Kurir Instan Panen Subuh (1–2 Jam)',
            eta: 'Estimasi tiba hari ini, 07:00 - 08:30 WIB',
            originalPrice: 'Rp10.000',
            price: 'Rp0',
            icon: LucideIcons.bike,
            featureBadge: 'Dikirim langsung via Thermal Insulated Bag (Cold-Box 4°C)',
          ),
          const SizedBox(height: 8),
          _buildLogisticsOption(
            index: 1,
            title: 'Kurir Pendingin Mitra Tani (Sameday)',
            eta: 'Tiba sore ini, 15:00 - 17:00 WIB',
            originalPrice: 'Rp15.000',
            price: 'Rp8.000',
            icon: LucideIcons.truck,
            featureBadge: 'Pendingin aktif komoditas rentan layu',
          ),
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: AppColors.primaryTint,
              borderRadius: BorderRadius.circular(8),
              border: Border.all(color: AppColors.primaryBorder),
            ),
            child: Row(
              children: [
                const Icon(LucideIcons.shieldAlert, size: 15, color: _tokopediaGreen),
                const SizedBox(width: 8),
                Expanded(
                  child: RichText(
                    text: TextSpan(
                      style: GoogleFonts.inter(fontSize: 10.5, color: AppColors.primaryDark, height: 1.3),
                      children: const [
                        TextSpan(text: 'Garansi Pasti Segar 2 Jam: ', style: TextStyle(fontWeight: FontWeight.w700)),
                        TextSpan(text: 'Sayur layu diganti 100% baru atau pengembalian saldo instan.'),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildLogisticsOption({
    required int index,
    required String title,
    required String eta,
    required String originalPrice,
    required String price,
    required IconData icon,
    required String featureBadge,
  }) {
    final bool isSelected = _selectedLogisticsIndex == index;

    return InkWell(
      onTap: () {
        setState(() => _selectedLogisticsIndex = index);
      },
      borderRadius: BorderRadius.circular(10),
      child: Container(
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: isSelected ? AppColors.primaryTint : Colors.white,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(
            color: isSelected ? _tokopediaGreen : AppColors.border,
            width: isSelected ? 1.5 : 1,
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Row(
                    children: [
                      Icon(icon, size: 16, color: _tokopediaGreen),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          title,
                          overflow: TextOverflow.ellipsis,
                          style: GoogleFonts.inter(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: AppColors.neutral,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (originalPrice.isNotEmpty) ...[
                      Text(
                        originalPrice,
                        style: GoogleFonts.inter(
                          fontSize: 10,
                          decoration: TextDecoration.lineThrough,
                          color: AppColors.neutralSubtle,
                        ),
                      ),
                      const SizedBox(width: 4),
                    ],
                    Text(
                      price,
                      style: GoogleFonts.inter(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: _tokopediaGreen,
                      ),
                    ),
                  ],
                ),
              ],
            ),
            Padding(
              padding: const EdgeInsets.only(left: 24, top: 2),
              child: Text(
                eta,
                style: GoogleFonts.inter(fontSize: 10.5, color: AppColors.neutralMuted),
              ),
            ),
            const SizedBox(height: 6),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(6),
                border: Border.all(color: AppColors.primaryBorder),
              ),
              child: Row(
                children: [
                  const Icon(LucideIcons.snowflake, size: 10, color: AppColors.primary),
                  const SizedBox(width: 4),
                  Expanded(
                    child: Text(
                      featureBadge,
                      overflow: TextOverflow.ellipsis,
                      style: GoogleFonts.inter(
                        fontSize: 9.5,
                        fontWeight: FontWeight.w600,
                        color: AppColors.primaryDark,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildVouchersAndBenefitsCard() {
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.all(14),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border.symmetric(horizontal: BorderSide(color: AppColors.surfaceCanvas)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'Voucher & Keuntungan',
                style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.neutral),
              ),
              Text(
                'Makin Hemat',
                style: GoogleFonts.inter(fontSize: 11, fontWeight: FontWeight.w700, color: _tokopediaGreen),
              ),
            ],
          ),
          const SizedBox(height: 10),
          // Coupon Selection Tile (Relocated from Cart Screen)
          InkWell(
            onTap: () {
              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(
                  content: Text('Voucher diskon otomatis diterapkan untuk pesanan Anda.'),
                  backgroundColor: _tokopediaGreen,
                  behavior: SnackBarBehavior.floating,
                  duration: Duration(seconds: 2),
                ),
              );
            },
            borderRadius: BorderRadius.circular(10),
            child: Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                gradient: const LinearGradient(
                  colors: [AppColors.primaryTint, Colors.white],
                ),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: AppColors.primaryBorder),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Row(
                      children: [
                        Container(
                          width: 30,
                          height: 30,
                          decoration: BoxDecoration(
                            color: AppColors.primaryTint,
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: const Icon(LucideIcons.ticket, size: 16, color: _tokopediaGreen),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Pakai promo makin hemat',
                                overflow: TextOverflow.ellipsis,
                                style: GoogleFonts.inter(
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w700,
                                  color: AppColors.neutral,
                                ),
                              ),
                              Text(
                                'Hemat hingga Rp25.000 tersedia',
                                overflow: TextOverflow.ellipsis,
                                style: GoogleFonts.inter(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w600,
                                  color: _tokopediaGreen,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    decoration: BoxDecoration(
                      color: AppColors.primaryTint,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          '2 Kupon',
                          style: GoogleFonts.inter(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w700,
                            color: AppColors.primaryDark,
                          ),
                        ),
                        const SizedBox(width: 4),
                        const Icon(LucideIcons.chevronRight, size: 11, color: AppColors.primaryDark),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              gradient: const LinearGradient(colors: [AppColors.primaryTint, AppColors.secondaryTint]),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: AppColors.primaryBorder),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Row(
                    children: [
                      Container(
                        width: 32,
                        height: 32,
                        decoration: BoxDecoration(
                          color: _tokopediaGreen,
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: const Icon(LucideIcons.tag, size: 16, color: Colors.white),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'BEBAS ONGKIR & Diskon Panen 10%',
                              overflow: TextOverflow.ellipsis,
                              style: GoogleFonts.inter(fontSize: 11.5, fontWeight: FontWeight.w700, color: AppColors.neutral),
                            ),
                            Text(
                              'Hemat total Rp15.000 untuk pengiriman instan',
                              overflow: TextOverflow.ellipsis,
                              style: GoogleFonts.inter(fontSize: 10, color: AppColors.primaryDark),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 6),
                const Icon(LucideIcons.checkCircle2, size: 18, color: _tokopediaGreen),
              ],
            ),
          ),
          const SizedBox(height: 10),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Row(
                  children: [
                    Container(
                      width: 26,
                      height: 26,
                      decoration: const BoxDecoration(
                        color: AppColors.tertiaryTint,
                        shape: BoxShape.circle,
                      ),
                      child: const Icon(LucideIcons.coins, size: 14, color: AppColors.tertiaryText),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Tukarkan 350 Koin LapakTani',
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.inter(fontSize: 11.5, fontWeight: FontWeight.w700, color: AppColors.neutral),
                          ),
                          Text(
                            'Hemat Rp350 dari saldo koin panen',
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.inter(fontSize: 10, color: AppColors.neutralMuted),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Switch(
                value: _useCoins,
                onChanged: (val) => setState(() => _useCoins = val),
                activeThumbColor: _tokopediaGreen,
              ),
            ],
          ),
        ],
      ),
    );
  }

  Future<void> _openPaymentSelectionScreen() async {
    final result = await Navigator.push<PaymentMethodOption>(
      context,
      MaterialPageRoute(
        builder: (_) => PaymentMethodSelectionScreen(currentSelectedCode: _selectedPaymentCode),
      ),
    );
    if (result != null && mounted) {
      setState(() {
        _selectedPaymentCode = result.code;
        _selectedPaymentMethod = result.title;
      });
    }
  }

  Widget _buildHarvestProtectionCard() {
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.all(14),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border.symmetric(horizontal: BorderSide(color: AppColors.surfaceCanvas)),
      ),
      child: InkWell(
        onTap: () {
          setState(() {
            _protectionActive = !_protectionActive;
          });
        },
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: 22,
              height: 22,
              child: Checkbox(
                value: _protectionActive,
                onChanged: (val) {
                  setState(() {
                    _protectionActive = val ?? true;
                  });
                },
                activeColor: _tokopediaGreen,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Row(
                          children: [
                            Flexible(
                              child: Text(
                                'Protokol Kesegaran Panen',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: GoogleFonts.inter(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: AppColors.neutral,
                                ),
                              ),
                            ),
                            const SizedBox(width: 4),
                            const Icon(LucideIcons.checkCircle2, size: 13, color: _tokopediaGreen),
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(
                        '+Rp1.000',
                        style: GoogleFonts.inter(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: AppColors.neutral,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 2),
                  Text(
                    'Jaminan ganti rugi 100% jika sayur & buah layu atau busuk saat tiba di alamat tujuan.',
                    style: GoogleFonts.inter(
                      fontSize: 10.5,
                      color: AppColors.neutralMuted,
                      height: 1.3,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildPaymentMethodCard() {
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.all(14),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border.symmetric(horizontal: BorderSide(color: AppColors.surfaceCanvas)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'Metode Pembayaran',
                style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.neutral),
              ),
              InkWell(
                onTap: _openPaymentSelectionScreen,
                child: Text(
                  'Lihat Semua',
                  style: GoogleFonts.inter(fontSize: 11, fontWeight: FontWeight.w700, color: _tokopediaGreen),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          _buildPaymentOption(
            code: 'LAPAKPAY_SIMULATOR',
            title: 'LapakPay (Simulasi)',
            subtitle: 'Saldo: Rp 2.500.000 / Simulasi Terpotong Otomatis',
            badge: 'Instan & Bebas Biaya',
            icon: LucideIcons.wallet,
            iconBg: AppColors.primaryTint,
            iconColor: _tokopediaGreen,
          ),
          const SizedBox(height: 8),
          _buildPaymentOption(
            code: 'BCA_VA',
            title: 'BCA Virtual Account',
            subtitle: 'Verifikasi otomatis instan 24/7',
            icon: LucideIcons.creditCard,
            iconBg: AppColors.secondaryTint,
            iconColor: AppColors.secondary,
          ),
          const SizedBox(height: 8),
          _buildPaymentOption(
            code: 'QRIS',
            title: 'QRIS (Semua Bank & E-Wallet)',
            subtitle: 'Pindai kode QR via aplikasi perbankan / e-Wallet',
            icon: LucideIcons.qrCode,
            iconBg: AppColors.primaryTint,
            iconColor: AppColors.secondary,
          ),
          const SizedBox(height: 8),
          _buildPaymentOption(
            code: 'TRANSFER_BANK',
            title: 'Transfer Bank Manual',
            subtitle: 'Kirim ke rekening resmi LapakTani',
            icon: LucideIcons.banknote,
            iconBg: AppColors.surfaceCanvas,
            iconColor: AppColors.neutralMuted,
          ),
        ],
      ),
    );
  }

  Widget _buildPaymentOption({
    required String code,
    required String title,
    required String subtitle,
    String? badge,
    required IconData icon,
    required Color iconBg,
    required Color iconColor,
  }) {
    final bool isSelected = _selectedPaymentCode == code || _selectedPaymentMethod == title;

    return InkWell(
      onTap: () {
        setState(() {
          _selectedPaymentCode = code;
          _selectedPaymentMethod = title;
        });
      },
      borderRadius: BorderRadius.circular(10),
      child: Container(
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: isSelected ? AppColors.primaryTint : Colors.white,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(
            color: isSelected ? _tokopediaGreen : AppColors.border,
            width: isSelected ? 1.5 : 1,
          ),
        ),
        child: Row(
          children: [
            Expanded(
              child: Row(
                children: [
                  Container(
                    width: 34,
                    height: 34,
                    decoration: BoxDecoration(
                      color: iconBg,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Icon(icon, size: 18, color: iconColor),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Wrap(
                          spacing: 6,
                          runSpacing: 3,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            Text(
                              title,
                              style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.neutral),
                            ),
                            if (badge != null)
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                                decoration: BoxDecoration(
                                  color: AppColors.primaryTint,
                                  borderRadius: BorderRadius.circular(4),
                                ),
                                child: Text(
                                  badge,
                                  style: GoogleFonts.inter(fontSize: 9, fontWeight: FontWeight.w700, color: AppColors.primaryDark),
                                ),
                              ),
                          ],
                        ),
                        const SizedBox(height: 1),
                        Text(
                          subtitle,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: GoogleFonts.inter(fontSize: 10.5, color: AppColors.neutralMuted),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            Icon(
              isSelected ? LucideIcons.checkCircle2 : LucideIcons.circle,
              size: 18,
              color: isSelected ? _tokopediaGreen : AppColors.neutralBorder,
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildCostBreakdownCard() {
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.all(14),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border.symmetric(horizontal: BorderSide(color: AppColors.surfaceCanvas)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Rincian Pembayaran',
            style: GoogleFonts.inter(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.neutral),
          ),
          const SizedBox(height: 10),
          _buildBreakdownRow('Total Harga Barang (${_items.length} barang)', _formatRupiah(_itemsSubtotal)),
          const SizedBox(height: 6),
          _buildBreakdownRow('Total Ongkos Kirim', _formatRupiah(_shippingOriginalCost)),
          const SizedBox(height: 6),
          _buildBreakdownRow('Diskon Ongkos Kirim', '-${_formatRupiah(_shippingDiscount)}', isHighlight: true),
          const SizedBox(height: 6),
          _buildBreakdownRow('Diskon Belanja Pertanian', '-${_formatRupiah(_shoppingDiscount)}', isHighlight: true),
          if (_protectionActive) ...[
            const SizedBox(height: 6),
            _buildBreakdownRow('Protokol Kesegaran Panen', _formatRupiah(_harvestProtectionFee)),
          ],
          if (_useCoins) ...[
            const SizedBox(height: 6),
            _buildBreakdownRow('Penggunaan Koin LapakTani', '-${_formatRupiah(_coinDiscount)}', isHighlight: true),
          ],
          const SizedBox(height: 6),
          _buildBreakdownRow('Biaya Jasa Aplikasi', _formatRupiah(_serviceFee)),
          if (_isPartaiCheckout) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.surfaceSoft,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: AppColors.surfaceSoftBorder),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Icon(LucideIcons.fileCheck2, size: 16, color: AppColors.primary),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          'Nota Kesepakatan Pembelian Partai (B2B)',
                          style: GoogleFonts.inter(
                            fontSize: 12,
                            fontWeight: FontWeight.w800,
                            color: AppColors.primaryDark,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _wholesaleNoteCtrl,
                    maxLines: 2,
                    style: GoogleFonts.inter(fontSize: 11.5),
                    decoration: const InputDecoration(
                      isDense: true,
                      filled: true,
                      fillColor: Colors.white,
                      border: OutlineInputBorder(),
                      labelText: 'Catatan Kesepakatan Partai',
                    ),
                  ),
                  CheckboxListTile(
                    contentPadding: EdgeInsets.zero,
                    dense: true,
                    activeColor: AppColors.primary,
                    value: _wholesaleAgreementAccepted,
                    onChanged: (v) => setState(
                      () => _wholesaleAgreementAccepted = v ?? true,
                    ),
                    title: Text(
                      'Saya menyetujui ketentuan transaksi Partai (B2B) dengan harga grosir penjual.',
                      style: GoogleFonts.inter(
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 10),
          const Divider(height: 1, color: AppColors.border),
          const SizedBox(height: 10),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Text(
                  'Total Tagihan',
                  style: GoogleFonts.inter(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.neutral),
                ),
              ),
              const SizedBox(width: 8),
              Text(
                _formatRupiah(_totalBilling),
                style: GoogleFonts.inter(fontSize: 16, fontWeight: FontWeight.w800, color: _tokopediaGreen),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildBreakdownRow(String label, String value, {bool isHighlight = false}) {
    return Row(
      children: [
        Expanded(
          child: Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: GoogleFonts.inter(
              fontSize: 11.5,
              color: isHighlight ? _tokopediaGreen : AppColors.neutralMuted,
              fontWeight: isHighlight ? FontWeight.w600 : FontWeight.w400,
            ),
          ),
        ),
        const SizedBox(width: 8),
        Text(
          value,
          style: GoogleFonts.inter(
            fontSize: 11.5,
            fontWeight: FontWeight.w600,
            color: isHighlight ? _tokopediaGreen : AppColors.neutral,
          ),
        ),
      ],
    );
  }

  Widget _buildStickyBottomBar() {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border(top: BorderSide(color: AppColors.border)),
        boxShadow: [
          BoxShadow(
            color: AppColors.shadowMedium,
            blurRadius: 10,
            offset: Offset(0, -3),
          ),
        ],
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'Total Tagihan',
                  style: GoogleFonts.inter(fontSize: 10, color: AppColors.neutralMuted),
                ),
                Text(
                  _formatRupiah(_totalBilling),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.inter(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: AppColors.neutral,
                  ),
                ),
                Row(
                  children: [
                    const Icon(LucideIcons.lock, size: 10, color: _tokopediaGreen),
                    const SizedBox(width: 4),
                    Flexible(
                      child: Text(
                        'Terenkripsi 256-bit • LapakTani Guarantee',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.inter(fontSize: 9, color: AppColors.neutralSubtle),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(width: 10),
          ElevatedButton(
            onPressed: _isSubmitting ? null : _handleCreateOrder,
            style: ElevatedButton.styleFrom(
              backgroundColor: _tokopediaGreen,
              disabledBackgroundColor: AppColors.neutralBorder,
              foregroundColor: Colors.white,
              elevation: 1,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
              padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 11),
            ),
            child: _isSubmitting
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                  )
                : Text(
                    'Bayar Sekarang',
                    style: GoogleFonts.inter(fontSize: 13, fontWeight: FontWeight.w700),
                  ),
          ),
        ],
      ),
    );
  }
}
