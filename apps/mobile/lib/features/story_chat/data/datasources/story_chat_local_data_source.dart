import 'package:drift/drift.dart';

import '../../../../core/storage/local_database.dart';
import '../../domain/entities/story_turn.dart';
import '../../domain/repositories/story_chat_repository.dart';

/// Yerel önbellek sözleşmesi.
///
/// Çevrimdışı YAZMA yapılmaz — arada state değişmiş olabilir. Offline yazılan
/// mesaj `MessageStatus.queued` olarak bekler ve kullanıcı onayıyla gönderilir.
abstract interface class StoryChatLocalDataSource {
  StoryMessage rowToMessage(Map<String, dynamic> row);

  Future<void> cacheMessages(String sessionId, List<Map<String, dynamic>> rows);

  Future<void> appendMessages(String sessionId, List<StoryMessage> messages);

  Future<StorySessionSnapshot> readCachedSession(String sessionId);

  Future<void> cacheSession({
    required String sessionId,
    required String storySlug,
    required int turnNumber,
    required int stateVersion,
  });

  /// Karakter slug → görünen ad (prompt değil, UI için).
  Future<Map<String, String>> characterNames(String sessionId);

  /// Sabitlenecek anı, mesajı üreten turn üzerinden bulunur.
  Future<String?> memoryIdForMessage(String messageId);

  Future<void> markPinned(String messageId);

  /// Turn sonrası ilerleme; hikâye adını ezmez.
  Future<void> updateProgress(String sessionId, int turnNumber, int stateVersion);

  Future<void> wipe();
}

class DriftStoryChatLocalDataSource implements StoryChatLocalDataSource {
  DriftStoryChatLocalDataSource(this._db);

  final LocalDatabase _db;

  /// Supabase satırını domain modeline çevirir.
  ///
  /// Gömülü ilişki (`characters(...)`) PostgREST'te bazen dizi, bazen nesne
  /// gelir; ikisini de karşılarız.
  @override
  StoryMessage rowToMessage(Map<String, dynamic> row) {
    final character = _embedded(row['characters']);
    final metadata = (row['metadata'] as Map?)?.cast<String, dynamic>() ?? const {};

    return StoryMessage(
      id: row['id'] as String,
      type: _typeFromWire(row['message_type'] as String?),
      content: row['content'] as String? ?? '',
      createdAt: DateTime.tryParse(row['created_at'] as String? ?? '') ?? DateTime.now(),
      characterSlug: character?['slug'] as String?,
      characterName: (character?['base_profile'] as Map?)?['name'] as String?,
      emotion: metadata['emotion'] as String?,
      gesture: metadata['gesture'] as String?,
      isPlayer: row['role'] == 'player',
      isPinned: metadata['isPinned'] == true,
    );
  }

  @override
  Future<void> cacheMessages(String sessionId, List<Map<String, dynamic>> rows) async {
    final characters = <String, String>{};

    final companions = <CachedMessagesCompanion>[];
    for (var index = 0; index < rows.length; index++) {
      final row = rows[index];
      final message = rowToMessage(row);
      if (message.characterSlug != null && message.characterName != null) {
        characters[message.characterSlug!] = message.characterName!;
      }
      companions.add(_toCompanion(sessionId, message, index));
    }

    await _db.replaceMessages(sessionId, companions);

    if (characters.isNotEmpty) {
      await _db.upsertCharacters([
        for (final entry in characters.entries)
          CachedCharactersCompanion.insert(
            sessionId: sessionId,
            slug: entry.key,
            displayName: entry.value,
          ),
      ]);
    }
  }

  @override
  Future<void> appendMessages(String sessionId, List<StoryMessage> messages) {
    return _db.appendMessages([
      for (var index = 0; index < messages.length; index++)
        _toCompanion(sessionId, messages[index], index),
    ]);
  }

  @override
  Future<StorySessionSnapshot> readCachedSession(String sessionId) async {
    final session = await _db.sessionById(sessionId);
    final rows = await _db.messagesFor(sessionId);

    return StorySessionSnapshot(
      sessionId: sessionId,
      storySlug: session?.storySlug ?? '',
      turnNumber: session?.turnNumber ?? 0,
      // Önbellekten okurken state_version'a GÜVENİLMEZ: sunucu ilerlemiş
      // olabilir. -1 gönderirsek sunucu SESSION_STATE_CONFLICT döner ve
      // kullanıcıya "güncel hâlini yükle" sorulur — sessizce üzerine yazmaktansa.
      stateVersion: session?.stateVersion ?? -1,
      messages: [
        for (final row in rows)
          StoryMessage(
            id: row.id,
            type: _typeFromWire(row.messageType),
            content: row.content,
            createdAt: row.createdAt,
            characterSlug: row.characterSlug,
            characterName: row.characterName,
            emotion: row.emotion,
            gesture: row.gesture,
            isPlayer: row.role == 'player',
            isPinned: row.isPinned,
          ),
      ],
      choices: const [],
    );
  }

  @override
  Future<void> cacheSession({
    required String sessionId,
    required String storySlug,
    required int turnNumber,
    required int stateVersion,
  }) {
    return _db.upsertSession(
      CachedSessionsCompanion.insert(
        id: sessionId,
        storySlug: storySlug,
        turnNumber: turnNumber,
        stateVersion: stateVersion,
        cachedAt: DateTime.now(),
      ),
    );
  }

  @override
  Future<void> updateProgress(String sessionId, int turnNumber, int stateVersion) =>
      _db.updateProgress(sessionId, turnNumber, stateVersion);

  @override
  Future<Map<String, String>> characterNames(String sessionId) => _db.characterNames(sessionId);

  @override
  Future<String?> memoryIdForMessage(String messageId) => _db.memoryIdForMessage(messageId);

  @override
  Future<void> markPinned(String messageId) => _db.markPinned(messageId);

  @override
  Future<void> wipe() => _db.wipe();

  CachedMessagesCompanion _toCompanion(String sessionId, StoryMessage message, int index) {
    return CachedMessagesCompanion.insert(
      id: message.id,
      sessionId: sessionId,
      role: message.isPlayer ? 'player' : (message.characterSlug == null ? 'narrator' : 'character'),
      messageType: _typeToWire(message.type),
      content: message.content,
      characterSlug: Value(message.characterSlug),
      characterName: Value(message.characterName),
      emotion: Value(message.emotion),
      gesture: Value(message.gesture),
      isPinned: Value(message.isPinned),
      sequenceIndex: Value(index),
      createdAt: message.createdAt,
    );
  }

  static Map<String, dynamic>? _embedded(dynamic value) {
    if (value == null) return null;
    if (value is List) {
      return value.isEmpty ? null : (value.first as Map).cast<String, dynamic>();
    }
    return (value as Map).cast<String, dynamic>();
  }

  static StoryMessageType _typeFromWire(String? wire) => switch (wire) {
        'narration' => StoryMessageType.narration,
        'inner_thought' => StoryMessageType.innerThought,
        'system_notice' => StoryMessageType.systemNotice,
        'scene_transition' => StoryMessageType.sceneTransition,
        'image' => StoryMessageType.image,
        'voice' => StoryMessageType.voice,
        _ => StoryMessageType.dialogue,
      };

  static String _typeToWire(StoryMessageType type) => switch (type) {
        StoryMessageType.narration => 'narration',
        StoryMessageType.innerThought => 'inner_thought',
        StoryMessageType.systemNotice => 'system_notice',
        StoryMessageType.sceneTransition => 'scene_transition',
        StoryMessageType.image => 'image',
        StoryMessageType.voice => 'voice',
        StoryMessageType.dialogue => 'dialogue',
      };
}
