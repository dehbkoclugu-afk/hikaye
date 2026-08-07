import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../../../story_chat/story_chat_providers.dart';
import '../../domain/story_summary.dart';

part 'discovery_controller.g.dart';

/// Keşif ekranının verisi.
///
/// Yayımlanmış hikâyeler + kullanıcının aktif oturumları tek sorguda birleşir;
/// "devam ettiklerin" satırı bu birleşimden çıkar.
@riverpod
Future<List<StorySummary>> discoveryController(DiscoveryControllerRef ref) async {
  final client = ref.watch(supabaseClientProvider);
  const locale = 'tr';

  final rows = await client
      .from('stories')
      .select(
        'id, slug, is_premium, estimated_minutes, cover_asset_path, '
        'story_localizations!inner(title, description, short_hook, tags, locale)',
      )
      .eq('status', 'published')
      .eq('story_localizations.locale', locale);

  final sessions = await client
      .from('story_sessions')
      .select('id, story_id, turn_number')
      .eq('status', 'active')
      .isFilter('parent_session_id', null)
      .order('last_played_at', ascending: false);

  final sessionByStory = {
    for (final s in sessions) s['story_id'] as String: s,
  };

  return [
    for (final row in rows)
      _toSummary(row, sessionByStory[row['id'] as String], client),
  ];
}

StorySummary _toSummary(
  Map<String, dynamic> row,
  Map<String, dynamic>? session,
  dynamic client,
) {
  // PostgREST gömülü ilişkiyi dizi olarak döndürür.
  final localizations = row['story_localizations'];
  final localization = (localizations is List ? localizations.first : localizations)
      as Map<String, dynamic>;

  final coverPath = row['cover_asset_path'] as String?;

  return StorySummary(
    id: row['id'] as String,
    slug: row['slug'] as String,
    title: localization['title'] as String,
    shortHook: localization['short_hook'] as String,
    description: localization['description'] as String,
    tags: List<String>.from(localization['tags'] as List? ?? const []),
    estimatedMinutes: row['estimated_minutes'] as int? ?? 60,
    isPremium: row['is_premium'] as bool? ?? false,
    coverUrl: coverPath == null
        ? null
        : client.storage.from('covers').getPublicUrl(coverPath) as String,
    activeSessionId: session?['id'] as String?,
    progressPercent: session == null ? null : _progress(session['turn_number'] as int),
  );
}

/// Kaba ilerleme göstergesi. Gerçek yüzde bölüm tamamlamadan gelir;
/// bu yalnızca kartın altındaki ince çizgi içindir.
int _progress(int turnNumber) => (turnNumber * 100 ~/ 150).clamp(1, 99);
