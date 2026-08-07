import '../../domain/entities/story_turn.dart';
import '../../domain/repositories/story_chat_repository.dart';
import '../datasources/story_chat_local_data_source.dart';
import '../datasources/story_chat_remote_data_source.dart';
import '../mappers/story_turn_mapper.dart';

class StoryChatRepositoryImpl implements StoryChatRepository {
  StoryChatRepositoryImpl(this._remote, this._local);

  final StoryChatRemoteDataSource _remote;
  final StoryChatLocalDataSource _local;

  @override
  Future<StorySessionSnapshot> getSession(String sessionId) async {
    try {
      final session = await _remote.fetchSession(sessionId);
      final rows = await _remote.fetchMessages(sessionId);
      final messages = rows.map(_local.rowToMessage).toList();

      final story = session['stories'];
      final storySlug =
          (story is List ? (story.first as Map)['slug'] : (story as Map)['slug']) as String;
      final turnNumber = session['turn_number'] as int;
      final stateVersion = session['state_version'] as int;

      // Çevrimdışı okuma için önbelleğe al.
      await _local.cacheMessages(sessionId, rows);
      await _local.cacheSession(
        sessionId: sessionId,
        storySlug: storySlug,
        turnNumber: turnNumber,
        stateVersion: stateVersion,
      );

      return StorySessionSnapshot(
        sessionId: sessionId,
        storySlug: storySlug,
        turnNumber: turnNumber,
        stateVersion: stateVersion,
        messages: messages,
        choices: const [],
      );
    } on Exception {
      // Bağlantı yoksa son bilinen hâli göster; kullanıcı boş ekran görmesin.
      return _local.readCachedSession(sessionId);
    }
  }

  @override
  Future<StoryTurnResult> sendTurn({
    required String sessionId,
    required StoryTurnInput input,
    required int clientStateVersion,
    required String idempotencyKey,
    DirectorMode directorMode = DirectorMode.automatic,
  }) async {
    final dto = await _remote.sendTurn(
      sessionId: sessionId,
      input: {
        'type': input.type.wireValue,
        'text': input.text,
        if (input.choiceId != null) 'choiceId': input.choiceId,
      },
      clientStateVersion: clientStateVersion,
      idempotencyKey: idempotencyKey,
      directorMode: directorMode.wireValue,
    );

    final names = await _local.characterNames(sessionId);
    final result = dto.toDomain(characterNames: names);

    await _local.appendMessages(sessionId, result.messages);
    await _local.updateProgress(sessionId, result.turnNumber, result.stateVersion);
    return result;
  }

  @override
  Future<void> pinMessage({required String sessionId, required String messageId}) async {
    final memoryId = await _local.memoryIdForMessage(messageId);
    if (memoryId == null) return;
    await _remote.correctMemory(memoryId: memoryId, action: 'pin');
    await _local.markPinned(messageId);
  }

  @override
  Future<String> createBranch({required String checkpointId, String? label}) {
    return _remote.createBranch(checkpointId: checkpointId, label: label);
  }

  @override
  Future<void> reportCanonIssue({
    required String sessionId,
    required String messageId,
    required String reason,
    String? note,
  }) async {
    await _remote.reportCanonIssue(
      sessionId: sessionId,
      messageId: messageId,
      reason: reason,
      note: note,
    );
  }
}
