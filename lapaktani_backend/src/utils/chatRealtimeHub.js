const userStreams = new Map();

function formatSseEvent(eventName, payload) {
  return `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
}

function isUserOnline(userId) {
  if (!userId) return false;
  const set = userStreams.get(String(userId));
  return Boolean(set && set.size > 0);
}

function getOnlineUserIds() {
  const online = [];
  for (const [userId, set] of userStreams.entries()) {
    if (set && set.size > 0) {
      online.push(userId);
    }
  }
  return online;
}

/**
 * Registers an SSE response stream for a user (supports multi-tab/multi-device).
 * Returns true if the user transitioned from offline -> online.
 */
function addClient(userId, res) {
  const key = String(userId);
  let set = userStreams.get(key);
  const wasOffline = !set || set.size === 0;
  if (!set) {
    set = new Set();
    userStreams.set(key, set);
  }
  set.add(res);
  return wasOffline;
}

/**
 * Unregisters an SSE response stream for a user.
 * Returns true if the user's last active stream closed (online -> offline).
 */
function removeClient(userId, res) {
  const key = String(userId);
  const set = userStreams.get(key);
  if (!set) return false;
  set.delete(res);
  if (set.size === 0) {
    userStreams.delete(key);
    return true;
  }
  return false;
}

function sendToUsers(userIds, eventName, payload) {
  if (!Array.isArray(userIds) || userIds.length === 0) return 0;
  const frame = formatSseEvent(eventName, payload);
  const uniqueIds = new Set(userIds.filter(Boolean).map((id) => String(id)));
  let deliveredCount = 0;

  for (const userId of uniqueIds) {
    const set = userStreams.get(userId);
    if (!set || set.size === 0) continue;

    for (const res of Array.from(set)) {
      if (!res || res.writableEnded || res.destroyed) {
        removeClient(userId, res);
        continue;
      }
      try {
        res.write(frame);
        deliveredCount += 1;
      } catch (_) {
        removeClient(userId, res);
      }
    }
  }

  return deliveredCount;
}

function emitNewMessage(participantIds, message) {
  if (!message) return 0;
  return sendToUsers(participantIds, 'chat:message', { message });
}

function emitReadReceipt(participantIds, { conversation_id, reader_id, read_at }) {
  return sendToUsers(participantIds, 'chat:read', {
    conversation_id,
    reader_id,
    read_at: read_at || new Date().toISOString(),
  });
}

function emitTyping(participantIds, { conversation_id, user_id, user_name, is_typing }) {
  return sendToUsers(participantIds, 'chat:typing', {
    conversation_id,
    user_id,
    user_name: user_name || 'Pengguna',
    is_typing: Boolean(is_typing),
  });
}

function emitPresence(peerUserIds, { user_id, online, last_seen }) {
  return sendToUsers(peerUserIds, 'chat:presence', {
    user_id,
    online: Boolean(online),
    last_seen: last_seen || new Date().toISOString(),
  });
}

function getHubStats() {
  let totalStreams = 0;
  for (const set of userStreams.values()) {
    totalStreams += set.size;
  }
  return {
    onlineUsers: userStreams.size,
    totalStreams,
  };
}

module.exports = {
  formatSseEvent,
  isUserOnline,
  getOnlineUserIds,
  addClient,
  removeClient,
  sendToUsers,
  emitNewMessage,
  emitReadReceipt,
  emitTyping,
  emitPresence,
  getHubStats,
};
