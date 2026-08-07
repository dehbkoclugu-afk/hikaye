import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../../../../core/errors/failure.dart';
import '../../../story_chat/story_chat_providers.dart';
import '../../data/free_chat_repository.dart';
import '../../domain/free_chat_message.dart';

part 'free_chat_controller.g.dart';

@riverpod
FreeChatRepository freeChatRepository(FreeChatRepositoryRef ref) =>
    FreeChatRepository(ref.watch(supabaseClientProvider));

@riverpod
class FreeChatController extends _$FreeChatController {
  @override
  Future<FreeChatState> build(String sessionId, String characterSlug) async {
    final messages = await ref.read(freeChatRepositoryProvider).history(
          sessionId: sessionId,
          characterSlug: characterSlug,
        );

    return FreeChatState(
      sessionId: sessionId,
      characterSlug: characterSlug,
      // Görünen ad hikâye önbelleğinden gelir; slug kullanıcıya gösterilmez.
      characterName: await _displayName(characterSlug),
      messages: messages,
    );
  }

  Future<void> send(String text) async {
    final current = state.valueOrNull;
    if (current == null || current.isSending || text.trim().isEmpty) return;

    final playerMessage = FreeChatMessage(
      content: text.trim(),
      isPlayer: true,
      createdAt: DateTime.now(),
      isPending: true,
    );

    state = AsyncData(
      current.copyWith(
        messages: [...current.messages, playerMessage],
        isSending: true,
        errorMessage: null,
      ),
    );

    try {
      final reply = await ref.read(freeChatRepositoryProvider).send(
            sessionId: sessionId,
            characterSlug: characterSlug,
            message: text.trim(),
          );

      state = AsyncData(
        current.copyWith(
          messages: [
            ...current.messages,
            playerMessage.copyWith(isPending: false),
            FreeChatMessage(
              content: reply,
              isPlayer: false,
              createdAt: DateTime.now(),
            ),
          ],
          isSending: false,
        ),
      );
    } on AppFailure catch (failure) {
      state = AsyncData(
        current.copyWith(
          messages: [
            ...current.messages,
            playerMessage.copyWith(isPending: false, isFailed: true),
          ],
          isSending: false,
          errorMessage: failure.userMessage,
        ),
      );
    }
  }

  Future<String> _displayName(String slug) async {
    final names = await ref.read(storyChatLocalDataSourceProvider).characterNames(sessionId);
    return names[slug] ?? slug;
  }
}
