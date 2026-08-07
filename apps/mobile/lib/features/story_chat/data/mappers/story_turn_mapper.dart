import 'package:uuid/uuid.dart';

import '../../domain/entities/story_turn.dart';
import '../dto/story_turn_dto.dart';

const _uuid = Uuid();

/// DTO → domain. Bilinmeyen enum değerleri sessizce güvenli varsayılana düşer:
/// sunucu yeni bir ton eklediğinde eski istemci çökmemeli.
extension StoryTurnResponseMapper on StoryTurnResponseDto {
  StoryTurnResult toDomain({required Map<String, String> characterNames}) {
    final now = DateTime.now();
    final messages = <StoryMessage>[];

    if (narration.trim().isNotEmpty) {
      messages.add(
        StoryMessage(
          id: _uuid.v4(),
          type: StoryMessageType.narration,
          content: narration,
          createdAt: now,
        ),
      );
    }

    for (final message in this.messages) {
      messages.add(
        StoryMessage(
          id: _uuid.v4(),
          type: StoryMessageType.dialogue,
          content: message.text,
          createdAt: now,
          characterSlug: message.characterSlug,
          characterName: characterNames[message.characterSlug] ?? message.characterSlug,
          emotion: message.emotion,
          gesture: message.gesture,
        ),
      );
    }

    return StoryTurnResult(
      turnNumber: turnNumber,
      stateVersion: stateVersion,
      messages: messages,
      choices: suggestedChoices.map((c) => c.toDomain()).toList(),
      relationshipChanges: relationshipChanges
          .map((c) => c.toDomain(characterNames[c.characterSlug] ?? c.characterSlug))
          .toList(),
      nextSceneSlug: sceneTransition?.nextSceneSlug,
      checkpointCreated: sceneTransition?.checkpointCreated ?? false,
      dailyRemaining: dailyRemaining,
      episode: episode == null
          ? null
          : EpisodeBoundary(
              completedTitle: episode!.completedTitle,
              nextTitle: episode!.nextTitle,
              nextSlug: episode!.nextSlug,
              isLocked: episode!.isLocked,
              unlockCostCrystals: episode!.unlockCostCrystals,
              isStoryEnd: episode!.isStoryEnd,
            ),
    );
  }
}

extension ChoiceMapper on ChoiceDto {
  StoryChoice toDomain() => StoryChoice(
        id: id,
        label: label,
        tone: switch (tone) {
          'bold' => ChoiceTone.bold,
          'vulnerable' => ChoiceTone.vulnerable,
          'unexpected' => ChoiceTone.unexpected,
          _ => ChoiceTone.safe,
        },
        inputType: switch (inputType) {
          'action' => StoryInputType.action,
          'inner_thought' => StoryInputType.innerThought,
          _ => StoryInputType.dialogue,
        },
      );
}

extension RelationshipChangeMapper on RelationshipChangeDto {
  RelationshipChange toDomain(String characterName) => RelationshipChange(
        characterSlug: characterSlug,
        characterName: characterName,
        trust: trust,
        attraction: attraction,
        respect: respect,
        resentment: resentment,
        fear: fear,
        intimacyStage: intimacyStage,
      );
}

/// Domain → wire. Sunucunun beklediği snake_case girdi türleri.
extension StoryInputTypeWire on StoryInputType {
  String get wireValue => switch (this) {
        StoryInputType.dialogue => 'dialogue',
        StoryInputType.action => 'action',
        StoryInputType.innerThought => 'inner_thought',
        StoryInputType.choice => 'choice',
        StoryInputType.directorAction => 'director_action',
      };
}

extension DirectorModeWire on DirectorMode {
  String get wireValue => switch (this) {
        DirectorMode.automatic => 'automatic',
        DirectorMode.stayInMoment => 'stay_in_moment',
        DirectorMode.progressStory => 'progress_story',
        DirectorMode.increaseTension => 'increase_tension',
        DirectorMode.softenTone => 'soften_tone',
      };
}
