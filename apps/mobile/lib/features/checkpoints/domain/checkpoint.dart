import 'package:freezed_annotation/freezed_annotation.dart';

part 'checkpoint.freezed.dart';

@freezed
class StoryCheckpoint with _$StoryCheckpoint {
  const factory StoryCheckpoint({
    required String id,
    required int turnNumber,
    required String label,
    required bool isAuto,
    String? sceneSlug,
    @Default(0) int branchCount,
  }) = _StoryCheckpoint;
}

@freezed
class StoryBranch with _$StoryBranch {
  const factory StoryBranch({
    required String sessionId,
    required String checkpointId,
    required String label,
    required int turnNumber,
    required String status,
  }) = _StoryBranch;
}

@freezed
class TimelineView with _$TimelineView {
  const factory TimelineView({
    required List<StoryCheckpoint> checkpoints,
    required List<StoryBranch> branches,
  }) = _TimelineView;
}
