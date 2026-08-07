import 'package:freezed_annotation/freezed_annotation.dart';

import '../../../../core/errors/failure.dart';
import '../../domain/entities/story_turn.dart';

part 'story_chat_state.freezed.dart';

@freezed
class StoryChatState with _$StoryChatState {
  const factory StoryChatState({
    required String sessionId,
    required int turnNumber,

    /// Sunucudaki state sürümü. Her turn'de artar; çakışma tespiti için
    /// isteklerle birlikte gönderilir.
    required int stateVersion,
    required List<StoryMessage> messages,
    required List<StoryChoice> choices,
    @Default(false) bool isGenerating,
    @Default(DirectorMode.automatic) DirectorMode directorMode,
    @Default(<RelationshipChange>[]) List<RelationshipChange> relationshipChanges,
    @Default(false) bool checkpointBanner,

    /// Dolu geldiğinde ekran bölüm sonuna yönlendirir.
    EpisodeBoundary? pendingEpisodeBoundary,
    int? dailyRemaining,
    AppFailure? failure,
    @Default(null) PendingTurn? pendingRetry,
  }) = _StoryChatState;

  const StoryChatState._();

  bool get canSend => !isGenerating;

  /// Ücretsiz kullanıcıya "hakkın azalıyor" uyarısı — hikâyenin ortasında
  /// sürpriz duvar çıkmasın diye.
  bool get shouldWarnQuota => dailyRemaining != null && dailyRemaining! <= 3;
}

@freezed
class PendingTurn with _$PendingTurn {
  const factory PendingTurn({
    required StoryTurnInput input,
    required String idempotencyKey,
  }) = _PendingTurn;
}
