export function toUserDto(user) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    status: user.status,
    createdAt: toIso(user.createdAt),
    updatedAt: toIso(user.updatedAt),
  };
}

export function toPreferencesDto(preferences) {
  return {
    currency: preferences.currency,
    locale: preferences.locale,
    preferences: preferences.preferences ?? {},
    updatedAt: toIso(preferences.updatedAt),
  };
}

export function toConversationDto(conversation) {
  return {
    id: conversation.id,
    title: conversation.title,
    status: conversation.status,
    createdAt: toIso(conversation.createdAt),
    updatedAt: toIso(conversation.updatedAt),
  };
}

export function toMessageDto(message) {
  return {
    id: message.id,
    conversationId: message.conversationId,
    role: message.role,
    content: message.content,
    metadata: message.metadata ?? null,
    createdAt: toIso(message.createdAt),
  };
}

function toIso(value) {
  if (value instanceof Date) return value.toISOString();
  return new Date(value).toISOString();
}
