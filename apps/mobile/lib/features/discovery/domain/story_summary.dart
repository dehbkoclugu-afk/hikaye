import 'package:freezed_annotation/freezed_annotation.dart';

part 'story_summary.freezed.dart';

@freezed
class StorySummary with _$StorySummary {
  const factory StorySummary({
    required String id,
    required String slug,
    required String title,
    required String shortHook,
    required String description,
    required List<String> tags,
    required int estimatedMinutes,
    required bool isPremium,
    String? coverUrl,

    /// Devam eden oturum varsa kart "Devam et" olur.
    String? activeSessionId,
    int? progressPercent,
  }) = _StorySummary;

  const StorySummary._();

  bool get isInProgress => activeSessionId != null;
}
