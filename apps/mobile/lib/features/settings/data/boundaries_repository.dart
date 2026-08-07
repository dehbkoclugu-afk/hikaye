import 'package:supabase_flutter/supabase_flutter.dart';

import '../../../core/errors/failure.dart';

/// Kullanıcı sınırları.
///
/// Sınırlar `player_profiles.boundaries` içinde durur ve doğrudan prompt'a
/// girer (`boundaryDirectives`). Yani buradaki bir değişiklik bir sonraki
/// mesajdan itibaren sahnenin nasıl yazıldığını değiştirir — kozmetik değil.
class BoundariesRepository {
  BoundariesRepository(this._client);

  final SupabaseClient _client;

  /// Düzenlenecek profil: varsayılan işaretli olan, yoksa en son oluşturulan.
  ///
  /// Kullanıcının birden fazla profili olabilir (her hikâyede farklı karakter).
  /// Ayarlardan yapılan değişiklik varsayılan profili etkiler; oyun içindeki
  /// değişiklik ise o oturumun profilini.
  Future<ProfileBoundaries> loadDefault() async {
    final userId = _client.auth.currentUser?.id;
    if (userId == null) throw const AuthenticationFailure();

    final rows = await _client
        .from('player_profiles')
        .select('id, name, boundaries, is_default')
        .eq('user_id', userId)
        .order('is_default', ascending: false)
        .order('created_at', ascending: false)
        .limit(1);

    if (rows.isEmpty) {
      // Henüz hiç hikâye başlatılmamış: varsayılanlar gösterilir, kaydetme
      // ilk profil oluşturulduğunda anlam kazanır.
      return const ProfileBoundaries(profileId: null, profileName: null);
    }

    final row = rows.first;
    return ProfileBoundaries.fromJson(
      profileId: row['id'] as String,
      profileName: row['name'] as String?,
      json: (row['boundaries'] as Map?)?.cast<String, dynamic>() ?? const {},
    );
  }

  Future<void> save(ProfileBoundaries boundaries) async {
    final profileId = boundaries.profileId;
    if (profileId == null) return;

    await _client
        .from('player_profiles')
        .update({'boundaries': boundaries.toJson()})
        .eq('id', profileId);
  }
}

class ProfileBoundaries {
  const ProfileBoundaries({
    required this.profileId,
    required this.profileName,
    this.romanceLevel = 'medium',
    this.jealousyLevel = 'low',
    this.violenceLevel = 'low',
    this.fadeToBlack = true,
    this.blockedTopics = const [],
  });

  final String? profileId;
  final String? profileName;
  final String romanceLevel;
  final String jealousyLevel;
  final String violenceLevel;
  final bool fadeToBlack;
  final List<String> blockedTopics;

  bool get isEditable => profileId != null;

  factory ProfileBoundaries.fromJson({
    required String? profileId,
    required String? profileName,
    required Map<String, dynamic> json,
  }) {
    return ProfileBoundaries(
      profileId: profileId,
      profileName: profileName,
      romanceLevel: json['romance_level'] as String? ?? 'medium',
      jealousyLevel: json['jealousy_level'] as String? ?? 'low',
      violenceLevel: json['violence_level'] as String? ?? 'low',
      // Varsayılan KORUMACI: alan yoksa perde kapanır.
      fadeToBlack: json['fade_to_black'] as bool? ?? true,
      blockedTopics: List<String>.from(json['blocked_topics'] as List? ?? const []),
    );
  }

  Map<String, dynamic> toJson() => {
        'romance_level': romanceLevel,
        'jealousy_level': jealousyLevel,
        'violence_level': violenceLevel,
        'fade_to_black': fadeToBlack,
        'blocked_topics': blockedTopics,
      };

  ProfileBoundaries copyWith({
    String? romanceLevel,
    String? jealousyLevel,
    String? violenceLevel,
    bool? fadeToBlack,
    List<String>? blockedTopics,
  }) {
    return ProfileBoundaries(
      profileId: profileId,
      profileName: profileName,
      romanceLevel: romanceLevel ?? this.romanceLevel,
      jealousyLevel: jealousyLevel ?? this.jealousyLevel,
      violenceLevel: violenceLevel ?? this.violenceLevel,
      fadeToBlack: fadeToBlack ?? this.fadeToBlack,
      blockedTopics: blockedTopics ?? this.blockedTopics,
    );
  }
}
