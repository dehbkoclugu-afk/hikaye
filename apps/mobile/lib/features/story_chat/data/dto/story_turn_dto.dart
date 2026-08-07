import 'package:freezed_annotation/freezed_annotation.dart';

part 'story_turn_dto.freezed.dart';
part 'story_turn_dto.g.dart';

/// Sunucu sözleşmesi (wire format). Domain modeline mapper ile çevrilir;
/// UI bu tipleri ASLA görmez — böylece API değişikliği ekranlara sızmaz.
@freezed
class StoryTurnResponseDto with _$StoryTurnResponseDto {
  const factory StoryTurnResponseDto({
    required int turnNumber,
    required int stateVersion,
    @Default('') String narration,
    @Default(<CharacterMessageDto>[]) List<CharacterMessageDto> messages,
    @Default(<ChoiceDto>[]) List<ChoiceDto> suggestedChoices,
    @Default(<RelationshipChangeDto>[]) List<RelationshipChangeDto> relationshipChanges,
    SceneTransitionDto? sceneTransition,
    EpisodeBoundaryDto? episode,
    int? dailyRemaining,
    @Default(false) bool replayed,
  }) = _StoryTurnResponseDto;

  factory StoryTurnResponseDto.fromJson(Map<String, dynamic> json) =>
      _$StoryTurnResponseDtoFromJson(json);
}

@freezed
class CharacterMessageDto with _$CharacterMessageDto {
  const factory CharacterMessageDto({
    required String characterSlug,
    required String text,
    @Default('neutral') String emotion,
    String? gesture,
  }) = _CharacterMessageDto;

  factory CharacterMessageDto.fromJson(Map<String, dynamic> json) =>
      _$CharacterMessageDtoFromJson(json);
}

@freezed
class ChoiceDto with _$ChoiceDto {
  const factory ChoiceDto({
    required String id,
    required String label,
    required String tone,
    required String inputType,
  }) = _ChoiceDto;

  factory ChoiceDto.fromJson(Map<String, dynamic> json) => _$ChoiceDtoFromJson(json);
}

@freezed
class RelationshipChangeDto with _$RelationshipChangeDto {
  const factory RelationshipChangeDto({
    required String characterSlug,
    @Default(0) int trust,
    @Default(0) int attraction,
    @Default(0) int respect,
    @Default(0) int resentment,
    @Default(0) int fear,
    String? intimacyStage,
  }) = _RelationshipChangeDto;

  factory RelationshipChangeDto.fromJson(Map<String, dynamic> json) =>
      _$RelationshipChangeDtoFromJson(json);
}

@freezed
class EpisodeBoundaryDto with _$EpisodeBoundaryDto {
  const factory EpisodeBoundaryDto({
    String? completedTitle,
    String? nextTitle,
    String? nextSlug,
    @Default(false) bool isLocked,
    @Default(0) int unlockCostCrystals,
    @Default(false) bool isStoryEnd,
  }) = _EpisodeBoundaryDto;

  factory EpisodeBoundaryDto.fromJson(Map<String, dynamic> json) =>
      _$EpisodeBoundaryDtoFromJson(json);
}

@freezed
class SceneTransitionDto with _$SceneTransitionDto {
  const factory SceneTransitionDto({
    String? nextSceneSlug,
    @Default(false) bool checkpointCreated,
  }) = _SceneTransitionDto;

  factory SceneTransitionDto.fromJson(Map<String, dynamic> json) =>
      _$SceneTransitionDtoFromJson(json);
}
