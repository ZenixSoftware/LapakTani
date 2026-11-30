class ChatParticipant {
  final String id;
  final String fullName;
  final String email;
  final int? roleId;
  final String role;
  final String? villageName;
  final bool online;

  const ChatParticipant({
    required this.id,
    required this.fullName,
    required this.email,
    this.roleId,
    required this.role,
    this.villageName,
    this.online = false,
  });

  factory ChatParticipant.fromJson(Map<String, dynamic> json) {
    return ChatParticipant(
      id: (json['id'] ?? '').toString(),
      fullName: (json['full_name'] ?? json['email'] ?? 'Pengguna LapakTani')
          .toString(),
      email: (json['email'] ?? '').toString(),
      roleId: json['role_id'] != null
          ? int.tryParse(json['role_id'].toString())
          : null,
      role: (json['role'] ?? 'petani').toString().toLowerCase(),
      villageName: json['village_name']?.toString(),
      online: json['online'] == true || json['online'] == 1,
    );
  }

  String get roleLabel {
    if (role == 'superadmin' || roleId == 6) return 'Super Admin';
    if (role == 'dinas' || roleId == 5) return 'Dinas Pertanian';
    if (role == 'penyuluh' || roleId == 2) return 'Penyuluh BPP';
    if (role == 'admin' || roleId == 3) return 'Penjual';
    if (role == 'pembeli' || roleId == 4) return 'Pembeli';
    return 'Petani';
  }
}

class ChatMessageModel {
  final String id;
  final String conversationId;
  final String senderId;
  final String senderName;
  final String senderRole;
  final String messageType;
  final String body;
  final Map<String, dynamic>? metadata;
  final DateTime? createdAt;
  final String deliveryStatus; // 'sending' | 'sent' | 'failed'

  const ChatMessageModel({
    required this.id,
    required this.conversationId,
    required this.senderId,
    required this.senderName,
    required this.senderRole,
    required this.messageType,
    required this.body,
    this.metadata,
    this.createdAt,
    this.deliveryStatus = 'sent',
  });

  ChatMessageModel copyWith({
    String? id,
    String? conversationId,
    String? senderId,
    String? senderName,
    String? senderRole,
    String? messageType,
    String? body,
    Map<String, dynamic>? metadata,
    DateTime? createdAt,
    String? deliveryStatus,
  }) {
    return ChatMessageModel(
      id: id ?? this.id,
      conversationId: conversationId ?? this.conversationId,
      senderId: senderId ?? this.senderId,
      senderName: senderName ?? this.senderName,
      senderRole: senderRole ?? this.senderRole,
      messageType: messageType ?? this.messageType,
      body: body ?? this.body,
      metadata: metadata ?? this.metadata,
      createdAt: createdAt ?? this.createdAt,
      deliveryStatus: deliveryStatus ?? this.deliveryStatus,
    );
  }

  factory ChatMessageModel.fromJson(Map<String, dynamic> json) {
    Map<String, dynamic>? parsedMeta;
    final rawMeta = json['metadata'];
    if (rawMeta is Map) {
      parsedMeta = Map<String, dynamic>.from(rawMeta);
    }

    return ChatMessageModel(
      id: (json['id'] ?? '').toString(),
      conversationId: (json['conversation_id'] ?? '').toString(),
      senderId: (json['sender_id'] ?? '').toString(),
      senderName: (json['sender_name'] ?? 'Pengguna LapakTani').toString(),
      senderRole: (json['sender_role'] ?? 'petani').toString().toLowerCase(),
      messageType:
          (json['message_type'] ?? 'TEXT').toString().toUpperCase(),
      body: (json['body'] ?? '').toString(),
      metadata: parsedMeta,
      createdAt: json['created_at'] != null
          ? DateTime.tryParse(json['created_at'].toString())
          : null,
      deliveryStatus: 'sent',
    );
  }
}

class ChatConversationModel {
  final String id;
  final String type;
  final String? orderId;
  final String title;
  final DateTime? updatedAt;
  final List<ChatParticipant> participants;
  final ChatParticipant? otherParticipant;
  final DateTime? otherLastReadAt;
  final bool otherOnline;
  final ChatMessageModel? lastMessage;
  final int unreadCount;

  const ChatConversationModel({
    required this.id,
    required this.type,
    this.orderId,
    required this.title,
    this.updatedAt,
    this.participants = const [],
    this.otherParticipant,
    this.otherLastReadAt,
    this.otherOnline = false,
    this.lastMessage,
    this.unreadCount = 0,
  });

  bool get isOrderChat => type.toUpperCase() == 'ORDER' || orderId != null;

  String get displayTitle {
    if (isOrderChat && title.isNotEmpty) return title;
    if (otherParticipant != null && otherParticipant!.fullName.isNotEmpty) {
      return otherParticipant!.fullName;
    }
    return title.isNotEmpty ? title : 'Ruang Obrolan';
  }

  ChatConversationModel copyWith({
    String? id,
    String? type,
    String? orderId,
    String? title,
    DateTime? updatedAt,
    List<ChatParticipant>? participants,
    ChatParticipant? otherParticipant,
    DateTime? otherLastReadAt,
    bool? otherOnline,
    ChatMessageModel? lastMessage,
    int? unreadCount,
  }) {
    return ChatConversationModel(
      id: id ?? this.id,
      type: type ?? this.type,
      orderId: orderId ?? this.orderId,
      title: title ?? this.title,
      updatedAt: updatedAt ?? this.updatedAt,
      participants: participants ?? this.participants,
      otherParticipant: otherParticipant ?? this.otherParticipant,
      otherLastReadAt: otherLastReadAt ?? this.otherLastReadAt,
      otherOnline: otherOnline ?? this.otherOnline,
      lastMessage: lastMessage ?? this.lastMessage,
      unreadCount: unreadCount ?? this.unreadCount,
    );
  }

  factory ChatConversationModel.fromJson(Map<String, dynamic> json) {
    final rawParts = json['participants'];
    final parts = rawParts is List
        ? rawParts
            .whereType<Map>()
            .map((e) => ChatParticipant.fromJson(Map<String, dynamic>.from(e)))
            .toList()
        : <ChatParticipant>[];

    final rawOther = json['other_participant'];
    final other = rawOther is Map
        ? ChatParticipant.fromJson(Map<String, dynamic>.from(rawOther))
        : (parts.isNotEmpty ? parts.first : null);

    final rawLast = json['last_message'];
    final lastMsg = rawLast is Map
        ? ChatMessageModel.fromJson(Map<String, dynamic>.from(rawLast))
        : null;

    return ChatConversationModel(
      id: (json['id'] ?? '').toString(),
      type: (json['type'] ?? 'DIRECT').toString().toUpperCase(),
      orderId: json['order_id']?.toString(),
      title: (json['title'] ?? '').toString(),
      updatedAt: json['updated_at'] != null
          ? DateTime.tryParse(json['updated_at'].toString())
          : null,
      participants: parts,
      otherParticipant: other,
      otherLastReadAt: json['other_last_read_at'] != null
          ? DateTime.tryParse(json['other_last_read_at'].toString())
          : null,
      otherOnline: json['other_online'] == true || json['other_online'] == 1,
      lastMessage: lastMsg,
      unreadCount:
          int.tryParse((json['unread_count'] ?? 0).toString()) ?? 0,
    );
  }
}

class ChatMessagesResponse {
  final List<ChatMessageModel> messages;
  final DateTime? otherLastReadAt;
  final bool otherOnline;

  const ChatMessagesResponse({
    required this.messages,
    this.otherLastReadAt,
    this.otherOnline = false,
  });
}

class ChatRealtimeEvent {
  final String type;
  final Map<String, dynamic> data;

  const ChatRealtimeEvent({
    required this.type,
    required this.data,
  });
}
