import 'dart:async';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';
import 'package:lucide_icons/lucide_icons.dart';

import '../../../core/theme/app_colors.dart';
import '../../auth/auth_repository.dart';
import '../models/chat_models.dart';
import '../services/chat_service.dart';

class ChatRoomScreen extends StatefulWidget {
  final ChatConversationModel conversation;

  const ChatRoomScreen({super.key, required this.conversation});

  @override
  State<ChatRoomScreen> createState() => _ChatRoomScreenState();
}

class _ChatRoomScreenState extends State<ChatRoomScreen> {
  final ChatService _chatService = ChatService();
  final TextEditingController _msgCtrl = TextEditingController();
  final ScrollController _scrollCtrl = ScrollController();

  bool _isLoading = true;
  bool _isSending = false;
  bool _otherOnline = false;
  bool _isOtherTyping = false;
  DateTime? _otherLastReadAt;
  List<ChatMessageModel> _messages = [];

  StreamSubscription<ChatRealtimeEvent>? _realtimeSub;
  Timer? _otherTypingResetTimer;
  Timer? _idleTypingTimer;
  DateTime? _lastTypingSentAt;
  bool _sentTyping = false;

  String get _currentUserId => AuthRepository().currentUser?.id ?? '';

  @override
  void initState() {
    super.initState();
    final otherId = widget.conversation.otherParticipant?.id ?? '';
    _otherOnline = widget.conversation.otherOnline ||
        (otherId.isNotEmpty && _chatService.onlineUserIds.contains(otherId));
    _otherLastReadAt = widget.conversation.otherLastReadAt;

    _chatService.retainRealtime();
    _realtimeSub = _chatService.realtimeEvents.listen(_handleRealtimeEvent);
    _loadMessages();
  }

  @override
  void dispose() {
    _realtimeSub?.cancel();
    _otherTypingResetTimer?.cancel();
    _idleTypingTimer?.cancel();
    if (_sentTyping) {
      _chatService.sendTyping(widget.conversation.id, false);
    }
    _chatService.releaseRealtime();
    _msgCtrl.dispose();
    _scrollCtrl.dispose();
    super.dispose();
  }

  void _handleRealtimeEvent(ChatRealtimeEvent event) {
    if (!mounted) return;
    final convId = widget.conversation.id;
    final otherId = widget.conversation.otherParticipant?.id ?? '';

    if (event.type == 'chat:connected') {
      if (otherId.isNotEmpty) {
        setState(() {
          _otherOnline = _chatService.onlineUserIds.contains(otherId);
        });
      }
      _loadMessages(silent: true);
      return;
    }

    if (event.type == 'chat:presence') {
      final uid = (event.data['user_id'] ?? '').toString();
      if (uid.isNotEmpty && uid == otherId) {
        setState(() {
          _otherOnline = event.data['online'] == true;
        });
      }
      return;
    }

    if (event.type == 'chat:typing') {
      final eventConvId = (event.data['conversation_id'] ?? '').toString();
      final uid = (event.data['user_id'] ?? '').toString();
      if (eventConvId != convId || uid == _currentUserId) return;

      final isTyping = event.data['is_typing'] == true;
      _otherTypingResetTimer?.cancel();
      setState(() => _isOtherTyping = isTyping);
      if (isTyping) {
        _otherTypingResetTimer = Timer(const Duration(milliseconds: 3500), () {
          if (mounted) {
            setState(() => _isOtherTyping = false);
          }
        });
      }
      return;
    }

    if (event.type == 'chat:read') {
      final eventConvId = (event.data['conversation_id'] ?? '').toString();
      final readerId = (event.data['reader_id'] ?? '').toString();
      if (eventConvId != convId || readerId == _currentUserId) return;
      final parsed = event.data['read_at'] != null
          ? DateTime.tryParse(event.data['read_at'].toString())
          : DateTime.now();
      if (parsed != null) {
        setState(() => _otherLastReadAt = parsed);
      }
      return;
    }

    if (event.type == 'chat:message') {
      final rawMsg = event.data['message'];
      if (rawMsg is! Map) return;
      final incoming = ChatMessageModel.fromJson(
        Map<String, dynamic>.from(rawMsg),
      );
      if (incoming.conversationId != convId) return;

      if (_messages.any((m) => m.id == incoming.id)) return;

      final tempIdx = _messages.indexWhere(
        (m) =>
            m.id.startsWith('temp-') &&
            m.senderId == incoming.senderId &&
            m.body == incoming.body,
      );

      setState(() {
        if (incoming.senderId != _currentUserId) {
          _isOtherTyping = false;
        }
        if (tempIdx != -1) {
          _messages[tempIdx] = incoming;
        } else {
          _messages.add(incoming);
        }
      });
      _scrollToBottom();

      if (incoming.senderId != _currentUserId) {
        _chatService.markConversationRead(convId);
      }
    }
  }

  Future<void> _loadMessages({bool silent = false}) async {
    if (!silent) {
      setState(() => _isLoading = true);
    }
    try {
      final res =
          await _chatService.fetchMessagesWithMeta(widget.conversation.id);
      if (!mounted) return;
      setState(() {
        _messages = res.messages;
        if (res.otherLastReadAt != null) {
          _otherLastReadAt = res.otherLastReadAt;
        }
        _otherOnline = res.otherOnline || _otherOnline;
        _isLoading = false;
      });
      if (!silent) {
        _scrollToBottom();
      }
    } catch (_) {
      if (mounted && !silent) {
        setState(() => _isLoading = false);
      }
    }
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollCtrl.hasClients) {
        _scrollCtrl.animateTo(
          _scrollCtrl.position.maxScrollExtent,
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOut,
        );
      }
    });
  }

  void _onDraftChanged(String value) {
    final trimmed = value.trim();
    final convId = widget.conversation.id;
    final now = DateTime.now();

    if (trimmed.isNotEmpty) {
      if (_lastTypingSentAt == null ||
          now.difference(_lastTypingSentAt!).inMilliseconds > 2400) {
        _lastTypingSentAt = now;
        _sentTyping = true;
        _chatService.sendTyping(convId, true);
      }
      _idleTypingTimer?.cancel();
      _idleTypingTimer = Timer(const Duration(seconds: 2), () {
        if (_sentTyping) {
          _sentTyping = false;
          _chatService.sendTyping(convId, false);
        }
      });
    } else {
      _idleTypingTimer?.cancel();
      if (_sentTyping) {
        _sentTyping = false;
        _chatService.sendTyping(convId, false);
      }
    }
  }

  Future<void> _handleSend([String? presetText]) async {
    final text = (presetText ?? _msgCtrl.text).trim();
    if (text.isEmpty || _isSending) return;

    if (presetText == null) _msgCtrl.clear();
    _idleTypingTimer?.cancel();
    if (_sentTyping) {
      _sentTyping = false;
      _chatService.sendTyping(widget.conversation.id, false);
    }

    final currentUser = AuthRepository().currentUser;
    final tempId = 'temp-${DateTime.now().microsecondsSinceEpoch}';
    final optimistic = ChatMessageModel(
      id: tempId,
      conversationId: widget.conversation.id,
      senderId: _currentUserId,
      senderName: currentUser?.fullName ?? 'Anda',
      senderRole: currentUser?.role ?? 'petani',
      messageType: 'TEXT',
      body: text,
      createdAt: DateTime.now(),
      deliveryStatus: 'sending',
    );

    setState(() {
      _isSending = true;
      _messages.add(optimistic);
    });
    _scrollToBottom();

    try {
      final created = await _chatService.sendMessage(
        widget.conversation.id,
        text,
      );
      if (!mounted) return;
      setState(() {
        final alreadyAdded = _messages.any((m) => m.id == created.id);
        if (alreadyAdded) {
          _messages.removeWhere((m) => m.id == tempId);
        } else {
          final idx = _messages.indexWhere((m) => m.id == tempId);
          if (idx != -1) {
            _messages[idx] = created;
          } else {
            _messages.add(created);
          }
        }
        _isSending = false;
      });
      _scrollToBottom();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _isSending = false;
        final idx = _messages.indexWhere((m) => m.id == tempId);
        if (idx != -1) {
          _messages[idx] = _messages[idx].copyWith(deliveryStatus: 'failed');
        }
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Gagal mengirim pesan: $e'),
          backgroundColor: AppColors.error,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final subtitleText = _isOtherTyping
        ? 'Sedang mengetik...'
        : (_otherOnline ? 'Online' : 'Offline');

    return Scaffold(
      backgroundColor: AppColors.surfaceCanvas,
      appBar: AppBar(
        backgroundColor: AppColors.surfaceCard,
        foregroundColor: AppColors.neutral,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0,
        shape: const Border(
          bottom: BorderSide(color: AppColors.border, width: 1),
        ),
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              widget.conversation.displayTitle,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: GoogleFonts.plusJakartaSans(
                fontSize: 15,
                fontWeight: FontWeight.w700,
                color: AppColors.neutral,
              ),
            ),
            Row(
              children: [
                if (_isOtherTyping || _otherOnline)
                  Container(
                    width: 6,
                    height: 6,
                    margin: const EdgeInsets.only(right: 5),
                    decoration: const BoxDecoration(
                      color: AppColors.primary,
                      shape: BoxShape.circle,
                    ),
                  ),
                Expanded(
                  child: Text(
                    subtitleText,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.plusJakartaSans(
                      fontSize: 11,
                      fontWeight:
                          _isOtherTyping ? FontWeight.w700 : FontWeight.w500,
                      color: _isOtherTyping || _otherOnline
                          ? AppColors.primary
                          : AppColors.neutralMuted,
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
      body: Column(
        children: [
          Expanded(
            child: _isLoading
                ? const Center(
                    child: CircularProgressIndicator(color: AppColors.primary),
                  )
                : _messages.isEmpty
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(24),
                          child: Text(
                            'Belum ada pesan. Mulai percakapan di bawah.',
                            textAlign: TextAlign.center,
                            style: GoogleFonts.plusJakartaSans(
                              fontSize: 12.5,
                              color: AppColors.neutralMuted,
                            ),
                          ),
                        ),
                      )
                    : ListView.builder(
                        controller: _scrollCtrl,
                        padding: const EdgeInsets.all(14),
                        itemCount: _messages.length,
                        itemBuilder: (ctx, idx) => _buildBubble(_messages[idx]),
                      ),
          ),
          SafeArea(
            top: false,
            child: Container(
              padding: const EdgeInsets.fromLTRB(12, 6, 12, 10),
              decoration: const BoxDecoration(
                color: Colors.white,
                border: Border(top: BorderSide(color: AppColors.outline)),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _msgCtrl,
                      minLines: 1,
                      maxLines: 3,
                      textInputAction: TextInputAction.send,
                      onChanged: _onDraftChanged,
                      onSubmitted: (_) => _handleSend(),
                      decoration: InputDecoration(
                        hintText: 'Tulis pesan atau konfirmasi...',
                        hintStyle: GoogleFonts.plusJakartaSans(
                          fontSize: 13,
                          color: AppColors.textMuted,
                        ),
                        filled: true,
                        fillColor: AppColors.background,
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: 14,
                          vertical: 10,
                        ),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(24),
                          borderSide: const BorderSide(color: AppColors.outline),
                        ),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(24),
                          borderSide: const BorderSide(color: AppColors.outline),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  CircleAvatar(
                    backgroundColor: AppColors.primary,
                    child: IconButton(
                      onPressed: _isSending ? null : () => _handleSend(),
                      icon: _isSending
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Colors.white,
                              ),
                            )
                          : const Icon(
                              LucideIcons.send,
                              size: 18,
                              color: Colors.white,
                            ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildOutgoingTick(ChatMessageModel msg) {
    if (msg.deliveryStatus == 'sending') {
      return const Icon(Icons.access_time_rounded, size: 13, color: Colors.white60);
    }
    if (msg.deliveryStatus == 'failed') {
      return const Icon(Icons.error_outline_rounded, size: 13, color: AppColors.tertiary);
    }
    final isRead = _otherLastReadAt != null &&
        msg.createdAt != null &&
        !msg.createdAt!.isAfter(_otherLastReadAt!);
    if (isRead) {
      return const Icon(Icons.done_all_rounded, size: 14, color: Colors.white);
    }
    if (_otherOnline) {
      return const Icon(Icons.done_all_rounded, size: 14, color: Colors.white60);
    }
    return const Icon(Icons.done_rounded, size: 14, color: Colors.white60);
  }

  Widget _buildBubble(ChatMessageModel msg) {
    final isMe = _currentUserId.isNotEmpty && msg.senderId == _currentUserId;
    final timeStr = msg.createdAt != null
        ? DateFormat('HH:mm').format(msg.createdAt!.toLocal())
        : '';

    if (msg.messageType == 'ORDER_CARD') {
      final meta = msg.metadata ?? {};
      final orderNo =
          meta['invoice_number'] ?? meta['order_number'] ?? meta['order_id'] ?? widget.conversation.orderId ?? '';
      final total = meta['total_amount'];
      final orderTier = (meta['order_tier'] ?? 'RETAIL').toString().toUpperCase();
      final isPartai = orderTier == 'PARTAI_B2B';
      final unitPrice = meta['applied_unit_price'];
      final discountSaved = num.tryParse('${meta['discount_saved'] ?? 0}') ?? 0;
      final agreementNote = meta['wholesale_agreement_note']?.toString();

      return Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: AppColors.warningSoft,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: AppColors.accent.withValues(alpha: 0.4)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(
                  LucideIcons.shoppingBag,
                  size: 15,
                  color: AppColors.warning,
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    'Ringkasan Pesanan ${orderNo.toString().isNotEmpty ? "#$orderNo" : ""}',
                    style: GoogleFonts.plusJakartaSans(
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                      color: AppColors.textPrimary,
                    ),
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                  decoration: BoxDecoration(
                    color: isPartai ? AppColors.primary : Colors.white,
                    borderRadius: BorderRadius.circular(6),
                    border: Border.all(
                      color: isPartai ? AppColors.primary : AppColors.outline,
                    ),
                  ),
                  child: Text(
                    isPartai ? 'PARTAI B2B' : 'RETAIL',
                    style: GoogleFonts.plusJakartaSans(
                      fontSize: 9.5,
                      fontWeight: FontWeight.w800,
                      color: isPartai ? Colors.white : AppColors.textSecondary,
                    ),
                  ),
                ),
                if (timeStr.isNotEmpty) ...[
                  const SizedBox(width: 6),
                  Text(
                    timeStr,
                    style: GoogleFonts.plusJakartaSans(
                      fontSize: 10,
                      color: AppColors.textMuted,
                    ),
                  ),
                ],
              ],
            ),
            const SizedBox(height: 6),
            Text(
              msg.body,
              style: GoogleFonts.plusJakartaSans(
                fontSize: 12.5,
                color: AppColors.textPrimary,
              ),
            ),
            if (unitPrice != null || total != null) ...[
              const SizedBox(height: 6),
              Wrap(
                spacing: 8,
                runSpacing: 4,
                children: [
                  if (unitPrice != null)
                    Text(
                      'Harga Satuan: Rp $unitPrice/kg',
                      style: GoogleFonts.plusJakartaSans(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        color: AppColors.textSecondary,
                      ),
                    ),
                  if (total != null)
                    Text(
                      'Total Nilai: Rp $total',
                      style: GoogleFonts.plusJakartaSans(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w800,
                        color: AppColors.primaryDark,
                      ),
                    ),
                  if (discountSaved > 0)
                    Text(
                      'Hemat: Rp ${discountSaved.round()}',
                      style: GoogleFonts.plusJakartaSans(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        color: AppColors.primary,
                      ),
                    ),
                ],
              ),
            ],
            if (isPartai && agreementNote != null && agreementNote.isNotEmpty) ...[
              const SizedBox(height: 6),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: AppColors.surfaceSoftBorder),
                ),
                child: Text(
                  'Nota Kesepakatan B2B: $agreementNote',
                  style: GoogleFonts.plusJakartaSans(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w600,
                    color: AppColors.primaryDark,
                  ),
                ),
              ),
            ],
          ],
        ),
      );
    }

    if (msg.messageType == 'ADVISORY_CARD') {
      final meta = msg.metadata ?? {};
      final desa = meta['desa']?.toString() ?? 'Sumenep';
      final komoditas = meta['komoditas']?.toString() ?? 'Komoditas Desa';
      return Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(13),
        decoration: BoxDecoration(
          color: AppColors.surfaceSoft,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: AppColors.surfaceSoftBorder),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(
                  LucideIcons.sprout,
                  size: 16,
                  color: AppColors.primary,
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    'Arahan Resmi BPP • Desa $desa ($komoditas)',
                    style: GoogleFonts.plusJakartaSans(
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                      color: AppColors.primaryDark,
                    ),
                  ),
                ),
                if (timeStr.isNotEmpty)
                  Text(
                    timeStr,
                    style: GoogleFonts.plusJakartaSans(
                      fontSize: 10,
                      color: AppColors.textMuted,
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              msg.body,
              style: GoogleFonts.plusJakartaSans(
                fontSize: 12.5,
                height: 1.45,
                color: AppColors.textPrimary,
              ),
            ),
          ],
        ),
      );
    }

    return Align(
      alignment: isMe ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 10),
        constraints: BoxConstraints(
          maxWidth: MediaQuery.of(context).size.width * 0.78,
        ),
        decoration: BoxDecoration(
          color: isMe ? AppColors.primary : Colors.white,
          borderRadius: BorderRadius.only(
            topLeft: const Radius.circular(14),
            topRight: const Radius.circular(14),
            bottomLeft: Radius.circular(isMe ? 14 : 4),
            bottomRight: Radius.circular(isMe ? 4 : 14),
          ),
          border: isMe ? null : Border.all(color: AppColors.outline),
        ),
        child: Column(
          crossAxisAlignment:
              isMe ? CrossAxisAlignment.end : CrossAxisAlignment.start,
          children: [
            if (!isMe) ...[
              Text(
                msg.senderName,
                style: GoogleFonts.plusJakartaSans(
                  fontSize: 10.5,
                  fontWeight: FontWeight.w700,
                  color: AppColors.primaryDark,
                ),
              ),
              const SizedBox(height: 2),
            ],
            Text(
              msg.body,
              style: GoogleFonts.plusJakartaSans(
                fontSize: 13,
                color: isMe ? Colors.white : AppColors.textPrimary,
              ),
            ),
            if (timeStr.isNotEmpty || isMe) ...[
              const SizedBox(height: 4),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (timeStr.isNotEmpty)
                    Text(
                      timeStr,
                      style: GoogleFonts.plusJakartaSans(
                        fontSize: 9.5,
                        color: isMe ? Colors.white70 : AppColors.textMuted,
                      ),
                    ),
                  if (isMe) ...[
                    const SizedBox(width: 4),
                    _buildOutgoingTick(msg),
                  ],
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
