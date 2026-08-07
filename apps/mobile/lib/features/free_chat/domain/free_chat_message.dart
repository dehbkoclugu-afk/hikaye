import 'package:freezed_annotation/freezed_annotation.dart';

part 'free_chat_message.freezed.dart';

@freezed
class FreeChatMessage with _$FreeChatMessage {
  const factory FreeChatMessage({
    required String content,
    required bool isPlayer,
    required DateTime createdAt,
    @Default(false) bool isPending,
    @Default(false) bool isFailed,
  }) = _FreeChatMessage;
}

@freezed
class FreeChatState with _$FreeChatState {
  const factory FreeChatState({
    required String sessionId,
    required String characterSlug,
    required String characterName,
    required List<FreeChatMessage> messages,
    @Default(false) bool isSending,
    String? errorMessage,
  }) = _FreeChatState;
}
