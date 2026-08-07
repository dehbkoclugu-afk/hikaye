import '../entities/story_turn.dart';

/// Domain sözleşmesi. Uygulama katmanı yalnızca bunu bilir; Supabase'i bilmez.
abstract interface class StoryChatRepository {
  Future<StorySessionSnapshot> getSession(String sessionId);

  /// Bir turn gönderir.
  ///
  /// [idempotencyKey] çağıran tarafından üretilir ve yeniden denemelerde
  /// AYNI kalır — böylece kopuk bağlantıda mesaj iki kez işlenmez.
  Future<StoryTurnResult> sendTurn({
    required String sessionId,
    required StoryTurnInput input,
    required int clientStateVersion,
    required String idempotencyKey,
    DirectorMode directorMode = DirectorMode.automatic,
  });

  Future<void> pinMessage({required String sessionId, required String messageId});

  Future<String> createBranch({required String checkpointId, String? label});

  Future<void> reportCanonIssue({
    required String sessionId,
    required String messageId,
    required String reason,
    String? note,
  });
}

class StorySessionSnapshot {
  const StorySessionSnapshot({
    required this.sessionId,
    required this.storySlug,
    required this.turnNumber,
    required this.stateVersion,
    required this.messages,
    required this.choices,
    this.dailyRemaining,
  });

  final String sessionId;
  final String storySlug;
  final int turnNumber;
  final int stateVersion;
  final List<StoryMessage> messages;
  final List<StoryChoice> choices;
  final int? dailyRemaining;
}
