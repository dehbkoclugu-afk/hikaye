import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../../../story_chat/story_chat_providers.dart';
import '../../data/player_profile_repository.dart';

part 'player_profile_controller.g.dart';

@riverpod
PlayerProfileRepository playerProfileRepository(PlayerProfileRepositoryRef ref) =>
    PlayerProfileRepository(ref.watch(supabaseClientProvider));

/// Profil oluşturma + hikâye başlatma.
///
/// AsyncValue döner; ekran yükleme ve hata durumunu doğrudan bundan okur.
/// Çift gönderim engellenir: işlem sürerken ikinci çağrı yok sayılır.
@riverpod
class PlayerProfileController extends _$PlayerProfileController {
  @override
  Future<StartedStory?> build(String storyId) async => null;

  Future<StartedStory?> submit(Map<String, dynamic> profile) async {
    if (state.isLoading) return null;

    state = const AsyncLoading();
    try {
      final started = await ref
          .read(playerProfileRepositoryProvider)
          .createProfileAndStart(storyId: storyId, profile: profile);

      state = AsyncData(started);
      return started;
    } catch (error, stackTrace) {
      state = AsyncError(error, stackTrace);
      return null;
    }
  }
}
