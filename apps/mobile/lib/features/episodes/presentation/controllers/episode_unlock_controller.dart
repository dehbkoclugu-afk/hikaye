import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../../../story_chat/story_chat_providers.dart';
import '../../data/episode_repository.dart';

part 'episode_unlock_controller.g.dart';

@riverpod
EpisodeRepository episodeRepository(EpisodeRepositoryRef ref) =>
    EpisodeRepository(ref.watch(supabaseClientProvider));

@riverpod
class EpisodeUnlockController extends _$EpisodeUnlockController {
  @override
  Future<UnlockResult?> build(String sessionId) async => null;

  /// Bölümü açar. Başarılıysa true döner; ekran sahneye geri döner.
  ///
  /// Çift dokunma korumalı: işlem sürerken ikinci çağrı yok sayılır, aksi
  /// hâlde kullanıcı aynı bölüm için iki kez kristal harcayabilirdi.
  Future<bool> unlock(String episodeSlug) async {
    if (state.isLoading) return false;

    state = const AsyncLoading();
    try {
      final result = await ref
          .read(episodeRepositoryProvider)
          .unlock(sessionId: sessionId, episodeSlug: episodeSlug);

      state = AsyncData(result);
      return true;
    } catch (error, stackTrace) {
      state = AsyncError(error, stackTrace);
      return false;
    }
  }
}
