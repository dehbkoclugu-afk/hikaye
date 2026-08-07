import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../../../story_chat/story_chat_providers.dart';
import '../../data/boundaries_repository.dart';

part 'boundaries_controller.g.dart';

@riverpod
BoundariesRepository boundariesRepository(BoundariesRepositoryRef ref) =>
    BoundariesRepository(ref.watch(supabaseClientProvider));

@riverpod
class BoundariesController extends _$BoundariesController {
  @override
  Future<ProfileBoundaries> build() {
    return ref.watch(boundariesRepositoryProvider).loadDefault();
  }

  /// Değişiklik önce yerelde gösterilir, sonra kaydedilir.
  ///
  /// Kaydetme başarısız olursa eski değere DÖNERİZ: kullanıcı sınırının
  /// kaydedildiğini sanıp güvenmemeli.
  ///
  /// Adı `update` değil `save`: AsyncNotifier'ın kendi `update` metodu var.
  Future<void> save(ProfileBoundaries updated) async {
    final previous = state.valueOrNull;
    state = AsyncData(updated);

    try {
      await ref.read(boundariesRepositoryProvider).save(updated);
    } catch (error, stackTrace) {
      if (previous != null) state = AsyncData(previous);
      state = AsyncError<ProfileBoundaries>(error, stackTrace)
          .copyWithPrevious(AsyncData(previous ?? updated));
    }
  }
}
