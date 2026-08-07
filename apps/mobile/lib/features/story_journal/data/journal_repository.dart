import 'package:supabase_flutter/supabase_flutter.dart';

import '../domain/journal.dart';

class JournalRepository {
  JournalRepository(this._client);

  final SupabaseClient _client;

  Future<StoryJournal> fetch(String sessionId) async {
    final response = await _client.functions.invoke(
      'story-memory',
      method: HttpMethod.get,
      queryParameters: {'sessionId': sessionId},
    );

    final data = (response.data as Map).cast<String, dynamic>();
    final secrets = (data['secrets'] as Map).cast<String, dynamic>();

    return StoryJournal(
      sessionId: sessionId,
      turnNumber: data['turnNumber'] as int? ?? 0,
      aboutPlayer: _entries(data['aboutPlayer']),
      importantMoments: _entries(data['importantMoments']),
      relationships: [
        for (final r in (data['relationships'] as List? ?? const []))
          JournalRelationship(
            characterSlug: r['characterSlug'] as String? ?? '',
            characterName: r['characterName'] as String? ?? '',
            trust: r['trust'] as String? ?? 'yok',
            attraction: r['attraction'] as String? ?? 'yok',
            resentment: r['resentment'] as String? ?? 'yok',
            intimacyStage: r['intimacyStage'] as String? ?? 'stranger',
          ),
      ],
      revealedSecrets: [
        for (final s in (secrets['revealed'] as List? ?? const []))
          RevealedSecret(
            slug: s['slug'] as String,
            truth: s['truth'] as String,
          ),
      ],
      totalSecretCount: secrets['totalCount'] as int? ?? 0,
      storyFacts: Map<String, String>.from(data['storyFacts'] as Map? ?? const {}),
    );
  }

  /// Kullanıcının hafıza düzeltmesi.
  ///
  /// Sunucuda orijinal kayıt SİLİNMEZ; pasifleştirilip düzeltilmiş yeni kayıt
  /// aktif yapılır, geçmiş izlenebilir kalır.
  Future<void> correct({
    required String memoryId,
    required MemoryAction action,
    String? content,
  }) async {
    await _client.functions.invoke(
      'story-memory',
      method: HttpMethod.patch,
      body: {
        'memoryId': memoryId,
        'action': action.name,
        if (content != null) 'content': content,
      },
    );
  }

  List<JournalEntry> _entries(dynamic raw) => [
        for (final e in (raw as List? ?? const []))
          JournalEntry(
            id: e['id'] as String,
            type: e['type'] as String? ?? 'fact',
            content: e['content'] as String? ?? '',
            isPinned: e['isPinned'] as bool? ?? false,
            characterSlug: e['characterSlug'] as String?,
            turnNumber: e['turnNumber'] as int?,
          ),
      ];
}
