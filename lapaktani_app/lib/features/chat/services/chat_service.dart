import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import '../../../core/config/app_config.dart';
import '../../../core/services/api_service.dart';
import '../models/chat_models.dart';
import 'chat_sse_client.dart';
import 'chat_sse_parser.dart';

class ChatService {
  static final ChatService _instance = ChatService._internal();
  factory ChatService() => _instance;
  ChatService._internal();

  final StreamController<ChatRealtimeEvent> _realtimeController =
      StreamController<ChatRealtimeEvent>.broadcast();
  final ValueNotifier<bool> isRealtimeConnected = ValueNotifier<bool>(false);
  final Set<String> onlineUserIds = <String>{};

  int _refCount = 0;
  CancelSseFn? _cancelSse;
  Timer? _reconnectTimer;
  int _reconnectAttempt = 0;
  bool _connecting = false;

  Stream<ChatRealtimeEvent> get realtimeEvents => _realtimeController.stream;

  void retainRealtime() {
    _refCount += 1;
    ensureRealtimeConnected();
  }

  void releaseRealtime() {
    if (_refCount > 0) {
      _refCount -= 1;
    }
    if (_refCount == 0) {
      disconnectRealtime();
    }
  }

  Future<void> ensureRealtimeConnected() async {
    if (_cancelSse != null || _connecting || _refCount <= 0) return;
    _connecting = true;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;

    try {
      await AppConfig.ensureLoaded();
      final token = await ApiService().getToken();
      if (token == null || token.trim().isEmpty || _refCount <= 0) {
        _connecting = false;
        return;
      }

      final url = '${AppConfig.baseUrl}/chat/stream';
      final headers = <String, String>{
        'Authorization': 'Bearer ${token.trim()}',
        'X-API-Key': AppConfig.apiKey,
        'Accept': 'text/event-stream',
        'Cache-Control': 'no-cache',
      };

      _cancelSse = connectChatSse(
        url: url,
        headers: headers,
        onOpen: () {
          _connecting = false;
          _reconnectAttempt = 0;
          isRealtimeConnected.value = true;
        },
        onEvent: _handleSseEvent,
        onError: (_, statusCode) {
          _connecting = false;
          _cancelSse = null;
          isRealtimeConnected.value = false;
          if (statusCode != 401 && statusCode != 403) {
            _scheduleReconnect();
          }
        },
        onDone: () {
          _connecting = false;
          _cancelSse = null;
          isRealtimeConnected.value = false;
          _scheduleReconnect();
        },
      );
    } catch (_) {
      _connecting = false;
      _cancelSse = null;
      isRealtimeConnected.value = false;
      _scheduleReconnect();
    }
  }

  void _handleSseEvent(SseEvent raw) {
    try {
      final decoded = jsonDecode(raw.data);
      if (decoded is! Map) return;
      final data = Map<String, dynamic>.from(decoded);

      if (raw.event == 'chat:connected') {
        final rawIds = data['online_user_ids'];
        if (rawIds is List) {
          onlineUserIds
            ..clear()
            ..addAll(rawIds.map((e) => e.toString()));
        }
      } else if (raw.event == 'chat:presence') {
        final uid = (data['user_id'] ?? '').toString();
        final online = data['online'] == true;
        if (uid.isNotEmpty) {
          if (online) {
            onlineUserIds.add(uid);
          } else {
            onlineUserIds.remove(uid);
          }
        }
      }

      if (!_realtimeController.isClosed) {
        _realtimeController.add(
          ChatRealtimeEvent(type: raw.event, data: data),
        );
      }
    } catch (_) {
      // Ignore malformed SSE payload
    }
  }

  void _scheduleReconnect() {
    if (_refCount <= 0 || _reconnectTimer != null) return;
    const delaysSec = [1, 2, 5, 10];
    final delay = delaysSec[_reconnectAttempt.clamp(0, delaysSec.length - 1)];
    _reconnectAttempt += 1;
    _reconnectTimer = Timer(Duration(seconds: delay), () {
      _reconnectTimer = null;
      ensureRealtimeConnected();
    });
  }

  void disconnectRealtime() {
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    _cancelSse?.call();
    _cancelSse = null;
    _connecting = false;
    _reconnectAttempt = 0;
    isRealtimeConnected.value = false;
  }

  Future<List<ChatConversationModel>> fetchConversations() async {
    final res = await ApiService.get('/chat/conversations');
    if (res.statusCode >= 200 && res.statusCode < 300) {
      final decoded = jsonDecode(res.body);
      if (decoded is Map && decoded['data'] is List) {
        return (decoded['data'] as List)
            .whereType<Map>()
            .map((e) =>
                ChatConversationModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
      }
    }
    return <ChatConversationModel>[];
  }

  Future<List<ChatParticipant>> fetchContacts({
    String? search,
    String? role,
  }) async {
    final queryParams = <String>[];
    final trimmedSearch = (search ?? '').trim();
    final trimmedRole = (role ?? '').trim().toLowerCase();
    if (trimmedSearch.isNotEmpty) {
      queryParams.add('search=${Uri.encodeQueryComponent(trimmedSearch)}');
    }
    if (trimmedRole.isNotEmpty && trimmedRole != 'all') {
      queryParams.add('role=${Uri.encodeQueryComponent(trimmedRole)}');
    }
    final qs = queryParams.isEmpty ? '' : '?${queryParams.join('&')}';
    final res = await ApiService.get('/chat/contacts$qs');
    if (res.statusCode >= 200 && res.statusCode < 300) {
      final decoded = jsonDecode(res.body);
      if (decoded is Map && decoded['data'] is List) {
        return (decoded['data'] as List)
            .whereType<Map>()
            .map((e) => ChatParticipant.fromJson(Map<String, dynamic>.from(e)))
            .toList();
      }
    }
    return <ChatParticipant>[];
  }

  Future<ChatConversationModel> openDirectConversation({
    String? targetUserId,
    String? targetEmail,
    String? targetRole,
    String? targetName,
    String? orderId,
    String? title,
    String? initialMessage,
    String messageType = 'TEXT',
    Map<String, dynamic>? metadata,
  }) async {
    final payload = <String, dynamic>{
      if (targetUserId != null && targetUserId.isNotEmpty)
        'target_user_id': targetUserId,
      if (targetEmail != null && targetEmail.isNotEmpty)
        'target_email': targetEmail,
      if (targetRole != null && targetRole.isNotEmpty)
        'target_role': targetRole,
      if (targetName != null && targetName.isNotEmpty)
        'target_name': targetName,
      if (orderId != null && orderId.isNotEmpty) 'order_id': orderId,
      if (title != null && title.isNotEmpty) 'title': title,
      if (initialMessage != null && initialMessage.isNotEmpty)
        'initial_message': initialMessage,
      'message_type': messageType,
      'metadata': ?metadata,
    };

    final res = await ApiService.post('/chat/conversations/direct', payload);
    final decoded = res.body.isNotEmpty ? jsonDecode(res.body) : {};
    if (res.statusCode >= 200 &&
        res.statusCode < 300 &&
        decoded is Map &&
        decoded['data'] is Map) {
      return ChatConversationModel.fromJson(
        Map<String, dynamic>.from(decoded['data'] as Map),
      );
    }

    final msg = decoded is Map && decoded['message'] != null
        ? decoded['message'].toString()
        : 'Gagal membuka ruang percakapan (${res.statusCode})';
    throw Exception(msg);
  }

  Future<ChatMessagesResponse> fetchMessagesWithMeta(String conversationId) async {
    final res =
        await ApiService.get('/chat/conversations/$conversationId/messages');
    if (res.statusCode >= 200 && res.statusCode < 300) {
      final decoded = jsonDecode(res.body);
      if (decoded is Map) {
        final rawList = decoded['data'];
        final messages = rawList is List
            ? rawList
                .whereType<Map>()
                .map((e) =>
                    ChatMessageModel.fromJson(Map<String, dynamic>.from(e)))
                .toList()
            : <ChatMessageModel>[];
        final otherReadAt = decoded['other_last_read_at'] != null
            ? DateTime.tryParse(decoded['other_last_read_at'].toString())
            : null;
        final otherOnline =
            decoded['other_online'] == true || decoded['other_online'] == 1;
        return ChatMessagesResponse(
          messages: messages,
          otherLastReadAt: otherReadAt,
          otherOnline: otherOnline,
        );
      }
    }
    return const ChatMessagesResponse(messages: <ChatMessageModel>[]);
  }

  Future<List<ChatMessageModel>> fetchMessages(String conversationId) async {
    final res = await fetchMessagesWithMeta(conversationId);
    return res.messages;
  }

  Future<void> markConversationRead(String conversationId) async {
    try {
      await ApiService.post('/chat/conversations/$conversationId/read', {});
    } catch (_) {}
  }

  Future<void> sendTyping(String conversationId, bool isTyping) async {
    try {
      await ApiService.post(
        '/chat/conversations/$conversationId/typing',
        {'is_typing': isTyping},
      );
    } catch (_) {}
  }

  Future<ChatMessageModel> sendMessage(
    String conversationId,
    String body, {
    String messageType = 'TEXT',
    Map<String, dynamic>? metadata,
  }) async {
    final res = await ApiService.post(
      '/chat/conversations/$conversationId/messages',
      {
        'body': body,
        'message_type': messageType,
        'metadata': ?metadata,
      },
    );
    final decoded = res.body.isNotEmpty ? jsonDecode(res.body) : {};
    if (res.statusCode >= 200 &&
        res.statusCode < 300 &&
        decoded is Map &&
        decoded['data'] is Map) {
      return ChatMessageModel.fromJson(
        Map<String, dynamic>.from(decoded['data'] as Map),
      );
    }
    final msg = decoded is Map && decoded['message'] != null
        ? decoded['message'].toString()
        : 'Gagal mengirim pesan (${res.statusCode})';
    throw Exception(msg);
  }
}
