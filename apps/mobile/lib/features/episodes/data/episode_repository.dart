import 'package:supabase_flutter/supabase_flutter.dart';

import '../../../core/errors/failure.dart';

/// Bölüm kilidi açma.
///
/// Fiyat İSTEMCİDEN gönderilmez; sunucu içerikten okur. İstemci yalnızca
/// hangi bölümü açmak istediğini söyler.
class EpisodeRepository {
  EpisodeRepository(this._client);

  final SupabaseClient _client;

  Future<UnlockResult> unlock({
    required String sessionId,
    required String episodeSlug,
  }) async {
    try {
      final response = await _client.functions.invoke(
        'story-episode-unlock',
        body: {'sessionId': sessionId, 'episodeSlug': episodeSlug},
      );

      final data = (response.data as Map).cast<String, dynamic>();
      if (data.containsKey('error')) throw _mapError(data['error']);

      return UnlockResult(
        alreadyUnlocked: data['alreadyUnlocked'] as bool? ?? false,
        spent: data['spent'] as int? ?? 0,
      );
    } on FunctionException catch (error) {
      throw _mapError((error.details as Map<String, dynamic>?)?['error']);
    }
  }

  AppFailure _mapError(dynamic error) {
    if (error is! Map) return const NetworkFailure();
    return AppFailure.fromCode(
      error['code'] as String? ?? 'INTERNAL',
      Map<String, dynamic>.from(error['details'] as Map? ?? const {}),
      error['message'] as String? ?? '',
    );
  }
}

class UnlockResult {
  const UnlockResult({required this.alreadyUnlocked, required this.spent});

  final bool alreadyUnlocked;
  final int spent;
}
