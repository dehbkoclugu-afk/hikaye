import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../../../story_chat/story_chat_providers.dart';
import '../../data/journal_repository.dart';
import '../../domain/journal.dart';

part 'journal_controller.g.dart';

@riverpod
JournalRepository journalRepository(JournalRepositoryRef ref) =>
    JournalRepository(ref.watch(supabaseClientProvider));

@riverpod
class JournalController extends _$JournalController {
  @override
  Future<StoryJournal> build(String sessionId) {
    return ref.watch(journalRepositoryProvider).fetch(sessionId);
  }

  /// Düzeltme sonrası defteri sunucudan tazeleriz.
  ///
  /// İyimser güncelleme YAPMIYORUZ: "edit" işlemi sunucuda yeni bir anı kaydı
  /// üretir (eskisi pasifleşir), yani doğru id yalnızca sunucudan gelir.
  Future<void> apply({
    required String memoryId,
    required MemoryAction action,
    String? content,
  }) async {
    final previous = state;
    state = const AsyncLoading<StoryJournal>().copyWithPrevious(previous);

    try {
      await ref.read(journalRepositoryProvider).correct(
            memoryId: memoryId,
            action: action,
            content: content,
          );
      ref.invalidateSelf();
    } catch (error, stackTrace) {
      state = AsyncError<StoryJournal>(error, stackTrace).copyWithPrevious(previous);
    }
  }
}
