import 'package:supabase_flutter/supabase_flutter.dart';

import '../../../core/errors/failure.dart';

/// Oyuncu profili + hikâye başlatma.
///
/// İki adım tek akışta: profil satırı yazılır, sonra `story-start` çağrılır.
/// Oturum açma kararı SUNUCUDA verilir — aynı hikâyede aktif oturum varsa
/// yenisi açılmaz, mevcut oturum döner.
class PlayerProfileRepository {
  PlayerProfileRepository(this._client);

  final SupabaseClient _client;

  Future<StartedStory> createProfileAndStart({
    required String storyId,
    required Map<String, dynamic> profile,
  }) async {
    final userId = _client.auth.currentUser?.id;
    if (userId == null) throw const AuthenticationFailure();

    final inserted = await _client
        .from('player_profiles')
        .insert({...profile, 'user_id': userId})
        .select('id')
        .single();

    try {
      final response = await _client.functions.invoke(
        'story-start',
        body: {
          'storyId': storyId,
          'playerProfileId': inserted['id'],
        },
      );

      final data = (response.data as Map).cast<String, dynamic>();
      if (data.containsKey('error')) throw _mapError(data['error']);

      return StartedStory(
        sessionId: data['sessionId'] as String,
        resumed: data['resumed'] as bool? ?? false,
      );
    } on FunctionException catch (error) {
      throw _mapError((error.details as Map<String, dynamic>?)?['error']);
    }
  }

  Future<List<Map<String, dynamic>>> existingProfiles() async {
    final userId = _client.auth.currentUser?.id;
    if (userId == null) return const [];

    final rows = await _client
        .from('player_profiles')
        .select('id, name, pronouns, personality, boundaries, is_default')
        .eq('user_id', userId)
        .order('created_at', ascending: false);

    return List<Map<String, dynamic>>.from(rows);
  }

  AppFailure _mapError(dynamic error) {
    if (error is! Map) return const UnknownFailure('bilinmeyen');
    return AppFailure.fromCode(
      error['code'] as String? ?? 'INTERNAL',
      Map<String, dynamic>.from(error['details'] as Map? ?? const {}),
      error['message'] as String? ?? '',
    );
  }
}

class StartedStory {
  const StartedStory({required this.sessionId, required this.resumed});

  final String sessionId;

  /// true ise yeni oturum açılmadı, mevcut oturuma devam ediliyor.
  final bool resumed;
}
