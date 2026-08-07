import 'package:freezed_annotation/freezed_annotation.dart';

part 'journal.freezed.dart';

/// Hikâye Defteri modeli.
///
/// Kritik nokta: burada YALNIZCA açılmış sırlar bulunur. Açılmamış bir sırrın
/// metni istemciye hiç gelmez — sunucu tarafında filtrelenir (story-memory).
@freezed
class StoryJournal with _$StoryJournal {
  const factory StoryJournal({
    required String sessionId,
    required int turnNumber,
    required List<JournalEntry> aboutPlayer,
    required List<JournalEntry> importantMoments,
    required List<JournalRelationship> relationships,
    required List<RevealedSecret> revealedSecrets,
    required int totalSecretCount,
    required Map<String, String> storyFacts,
  }) = _StoryJournal;

  const StoryJournal._();

  String get secretProgress => '${revealedSecrets.length}/$totalSecretCount';
}

@freezed
class JournalEntry with _$JournalEntry {
  const factory JournalEntry({
    required String id,
    required String type,
    required String content,
    required bool isPinned,
    String? characterSlug,
    int? turnNumber,
  }) = _JournalEntry;
}

@freezed
class JournalRelationship with _$JournalRelationship {
  const factory JournalRelationship({
    required String characterSlug,
    required String characterName,

    /// Ham puan değil, bant ("yüksek", "orta"). Sayı göstermek oyunlaştırma
    /// hissi yaratır ve romantik tonu bozar.
    required String trust,
    required String attraction,
    required String resentment,
    required String intimacyStage,
  }) = _JournalRelationship;
}

@freezed
class RevealedSecret with _$RevealedSecret {
  const factory RevealedSecret({
    required String slug,
    required String truth,
  }) = _RevealedSecret;
}

enum MemoryAction { pin, unpin, forget, edit }
