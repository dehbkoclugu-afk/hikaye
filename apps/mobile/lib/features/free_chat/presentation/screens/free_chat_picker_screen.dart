import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../app/router/app_router.dart';
import '../../../story_chat/story_chat_providers.dart';

/// Kiminle konuşacaksın?
///
/// Karakter listesi yerel önbellekten gelir — sahnede gerçekten karşılaştığın
/// karakterler. Hiç tanışmadığın biriyle sohbet açılmaz.
class FreeChatPickerScreen extends ConsumerWidget {
  const FreeChatPickerScreen({required this.sessionId, super.key});

  final String sessionId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final future = ref.watch(sessionCharactersProvider(sessionId));

    return Scaffold(
      appBar: AppBar(title: const Text('Kiminle konuşmak istersin?')),
      body: future.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (_, __) => const Center(child: Text('Karakterler yüklenemedi.')),
        data: (characters) {
          if (characters.isEmpty) {
            return const Center(
              child: Padding(
                padding: EdgeInsets.all(32),
                child: Text(
                  'Henüz kimseyle tanışmadın. Hikâyede biraz ilerle.',
                  textAlign: TextAlign.center,
                ),
              ),
            );
          }

          return ListView(
            children: [
              for (final entry in characters.entries)
                ListTile(
                  leading: CircleAvatar(child: Text(entry.value.characters.first)),
                  title: Text(entry.value),
                  onTap: () => context.push(
                    AppRoutes.freeChatPath(sessionId, entry.key),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}

final sessionCharactersProvider =
    FutureProvider.family<Map<String, String>, String>((ref, sessionId) {
  return ref.watch(storyChatLocalDataSourceProvider).characterNames(sessionId);
});
