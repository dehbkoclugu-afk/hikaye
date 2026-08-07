import 'package:freezed_annotation/freezed_annotation.dart';

part 'story_turn.freezed.dart';

/// Domain katmanı: Flutter, Supabase veya OpenAI bilgisi YOKTUR.
/// Bu tipler hem UI hem test tarafından kullanılır.

enum StoryInputType { dialogue, action, innerThought, choice, directorAction }

enum DirectorMode { automatic, stayInMoment, progressStory, increaseTension, softenTone }

enum MessageStatus { sending, sent, failed, queued }

enum ChoiceTone { safe, bold, vulnerable, unexpected }

enum StoryMessageType {
  dialogue,
  narration,
  innerThought,
  systemNotice,
  sceneTransition,
  image,
  voice,
}

@freezed
class StoryMessage with _$StoryMessage {
  const factory StoryMessage({
    required String id,
    required StoryMessageType type,
    required String content,
    required DateTime createdAt,
    @Default(MessageStatus.sent) MessageStatus status,
    String? characterSlug,
    String? characterName,
    String? emotion,
    String? gesture,
    @Default(false) bool isPlayer,
    @Default(false) bool isPinned,
  }) = _StoryMessage;

  const StoryMessage._();

  factory StoryMessage.player({
    required String id,
    required String text,
    required StoryInputType inputType,
    required DateTime createdAt,
    MessageStatus status = MessageStatus.sending,
  }) =>
      StoryMessage(
        id: id,
        type: switch (inputType) {
          StoryInputType.innerThought => StoryMessageType.innerThought,
          StoryInputType.action => StoryMessageType.narration,
          _ => StoryMessageType.dialogue,
        },
        content: text,
        createdAt: createdAt,
        status: status,
        isPlayer: true,
      );
}

@freezed
class StoryChoice with _$StoryChoice {
  const factory StoryChoice({
    required String id,
    required String label,
    required ChoiceTone tone,
    required StoryInputType inputType,
  }) = _StoryChoice;
}

@freezed
class RelationshipChange with _$RelationshipChange {
  const factory RelationshipChange({
    required String characterSlug,
    required String characterName,
    @Default(0) int trust,
    @Default(0) int attraction,
    @Default(0) int respect,
    @Default(0) int resentment,

    /// Her hikâye aynı metrikleri kullanmaz — "Karanlık Akademi" korkuyu da
    /// sayar. Sunucu göndermezse 0 kalır.
    @Default(0) int fear,
    String? intimacyStage,
  }) = _RelationshipChange;

  const RelationshipChange._();

  /// Kullanıcıya sayı göstermeyiz; yön gösteririz.
  bool get isPositive => trust + attraction + respect - resentment - fear > 0;

  bool get isMeaningful =>
      trust.abs() + attraction.abs() + respect.abs() + resentment.abs() + fear.abs() >= 3;

  /// Korku baskınsa "yaklaştı/uzaklaştı" yanlış olur; ayrı gösterilir.
  bool get isFearDriven => fear.abs() > trust.abs() + attraction.abs();
}

@freezed
class StoryTurnResult with _$StoryTurnResult {
  const factory StoryTurnResult({
    required int turnNumber,
    required int stateVersion,
    required List<StoryMessage> messages,
    required List<StoryChoice> choices,
    @Default(<RelationshipChange>[]) List<RelationshipChange> relationshipChanges,
    String? nextSceneSlug,
    @Default(false) bool checkpointCreated,
    int? dailyRemaining,

    /// Bölüm sınırına gelindiyse dolu gelir; bölüm sonu ekranını tetikler.
    EpisodeBoundary? episode,
  }) = _StoryTurnResult;
}

/// Bölüm sonu bilgisi.
///
/// Kilitliyse sunucu sahne geçişini YAPMAMIŞTIR — kullanıcı bölüm sonunda
/// tutulur ve paywall burada gösterilir, sahnenin ortasında değil.
@freezed
class EpisodeBoundary with _$EpisodeBoundary {
  const factory EpisodeBoundary({
    String? completedTitle,
    String? nextTitle,
    String? nextSlug,
    @Default(false) bool isLocked,
    @Default(0) int unlockCostCrystals,
    @Default(false) bool isStoryEnd,
  }) = _EpisodeBoundary;
}

@freezed
class StoryTurnInput with _$StoryTurnInput {
  const factory StoryTurnInput({
    required StoryInputType type,
    required String text,
    String? choiceId,
  }) = _StoryTurnInput;

  const StoryTurnInput._();

  factory StoryTurnInput.dialogue(String text) =>
      StoryTurnInput(type: StoryInputType.dialogue, text: text);

  factory StoryTurnInput.action(String text) =>
      StoryTurnInput(type: StoryInputType.action, text: text);

  factory StoryTurnInput.innerThought(String text) =>
      StoryTurnInput(type: StoryInputType.innerThought, text: text);

  factory StoryTurnInput.choice(StoryChoice choice) => StoryTurnInput(
        type: choice.inputType,
        text: choice.label,
        choiceId: choice.id,
      );
}
