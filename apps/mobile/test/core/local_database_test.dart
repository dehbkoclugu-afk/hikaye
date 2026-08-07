import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:secret_chapters/core/storage/local_database.dart';
import 'package:secret_chapters/features/story_chat/data/datasources/story_chat_local_data_source.dart';
import 'package:secret_chapters/features/story_chat/domain/entities/story_turn.dart';

void main() {
  late LocalDatabase db;
  late DriftStoryChatLocalDataSource local;

  setUp(() {
    db = LocalDatabase.forTesting(NativeDatabase.memory());
    local = DriftStoryChatLocalDataSource(db);
  });

  tearDown(() => db.close());

  Map<String, dynamic> row({
    required String id,
    String role = 'character',
    String type = 'dialogue',
    String content = 'Otur.',
    Map<String, dynamic>? character,
    Map<String, dynamic>? metadata,
  }) =>
      {
        'id': id,
        'role': role,
        'message_type': type,
        'content': content,
        'created_at': DateTime(2026, 1, 1, 12).toIso8601String(),
        'metadata': metadata ?? const {'emotion': 'hurt'},
        'characters': character,
      };

  test('gömülü karakter ilişkisi hem dizi hem nesne olarak okunur', () {
    final asObject = local.rowToMessage(
      row(id: 'a', character: {
        'slug': 'kerem',
        'base_profile': {'name': 'Kerem Arslan'},
      },),
    );
    final asList = local.rowToMessage(
      row(id: 'b', character: null)
        ..['characters'] = [
          {
            'slug': 'kerem',
            'base_profile': {'name': 'Kerem Arslan'},
          },
        ],
    );

    expect(asObject.characterName, 'Kerem Arslan');
    expect(asList.characterName, 'Kerem Arslan');
    expect(asObject.emotion, 'hurt');
  });

  test('mesajlar önbelleğe alınır ve sırayla geri okunur', () async {
    await local.cacheMessages('s1', [
      row(id: 'm1', role: 'narrator', type: 'narration', content: 'Kapı kapandı.'),
      row(id: 'm2', character: {
        'slug': 'kerem',
        'base_profile': {'name': 'Kerem Arslan'},
      },),
    ]);
    await local.cacheSession(
      sessionId: 's1',
      storySlug: 'contract_marriage',
      turnNumber: 4,
      stateVersion: 4,
    );

    final snapshot = await local.readCachedSession('s1');

    expect(snapshot.messages, hasLength(2));
    expect(snapshot.messages.first.type, StoryMessageType.narration);
    expect(snapshot.messages.last.characterName, 'Kerem Arslan');
    expect(snapshot.storySlug, 'contract_marriage');
    expect(snapshot.turnNumber, 4);
  });

  test('karakter adları önbellekten okunur', () async {
    await local.cacheMessages('s1', [
      row(id: 'm1', character: {
        'slug': 'kerem',
        'base_profile': {'name': 'Kerem Arslan'},
      },),
    ]);

    expect(await local.characterNames('s1'), {'kerem': 'Kerem Arslan'});
  });

  test('önbellekte oturum yoksa stateVersion -1 döner', () async {
    // -1, sunucuda SESSION_STATE_CONFLICT tetikler; kullanıcıya "güncel hâlini
    // yükle" sorulur. Sessizce 0 göndermek eski state üzerine yazardı.
    final snapshot = await local.readCachedSession('bilinmeyen');

    expect(snapshot.stateVersion, -1);
    expect(snapshot.messages, isEmpty);
  });

  test('ilerleme güncellemesi hikâye adını ezmez', () async {
    await local.cacheSession(
      sessionId: 's1',
      storySlug: 'contract_marriage',
      turnNumber: 1,
      stateVersion: 1,
    );

    await local.updateProgress('s1', 9, 9);
    final snapshot = await local.readCachedSession('s1');

    expect(snapshot.turnNumber, 9);
    expect(snapshot.stateVersion, 9);
    expect(snapshot.storySlug, 'contract_marriage');
  });

  test('yeni turn mesajları eskilerin üzerine eklenir', () async {
    await local.cacheMessages('s1', [row(id: 'm1')]);

    await local.appendMessages('s1', [
      StoryMessage(
        id: 'm2',
        type: StoryMessageType.dialogue,
        content: 'Yeni replik',
        createdAt: DateTime(2026, 1, 1, 13),
        characterSlug: 'kerem',
      ),
    ]);

    final snapshot = await local.readCachedSession('s1');
    expect(snapshot.messages.map((m) => m.id), ['m1', 'm2']);
  });

  test('wipe her şeyi siler (hesap silme / çıkış)', () async {
    await local.cacheMessages('s1', [row(id: 'm1')]);
    await local.cacheSession(
      sessionId: 's1',
      storySlug: 'x',
      turnNumber: 1,
      stateVersion: 1,
    );

    await local.wipe();
    final snapshot = await local.readCachedSession('s1');

    expect(snapshot.messages, isEmpty);
    expect(snapshot.stateVersion, -1);
  });
}
