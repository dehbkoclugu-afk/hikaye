import 'package:flutter/material.dart';

import '../../domain/entities/story_turn.dart';

/// Sahnedeki karakterlerin portreleri. Kyarapu'nun çoklu karakter sahnesi
/// yaklaşımı: kullanıcı masada kimin oturduğunu görebilmeli.
class CharacterStrip extends StatelessWidget {
  const CharacterStrip({required this.messages, super.key});

  final List<StoryMessage> messages;

  @override
  Widget build(BuildContext context) {
    // Director config gelecekteki karakterleri ele verebildiği için istemciye
    // açılmaz. Strip yalnız oyuncunun bu oturumda gerçekten gördüğü karakterleri
    // gösterir; böylece spoiler üretmeden boş placeholder olmaktan çıkar.
    final characters = <String, String>{};
    for (final message in messages) {
      final slug = message.characterSlug;
      if (slug != null) characters[slug] = message.characterName ?? slug;
    }

    if (characters.isEmpty) return const SizedBox.shrink();

    return SizedBox(
      height: 72,
      child: ListView.separated(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
        scrollDirection: Axis.horizontal,
        itemCount: characters.length,
        separatorBuilder: (_, __) => const SizedBox(width: 10),
        itemBuilder: (context, index) {
          final entry = characters.entries.elementAt(index);
          final initial = entry.value.trim().isEmpty ? '?' : entry.value.trim()[0].toUpperCase();
          return Tooltip(
            message: entry.value,
            child: CircleAvatar(
              radius: 24,
              backgroundColor: Theme.of(context).colorScheme.surfaceContainerHighest,
              child: Text(initial),
            ),
          );
        },
      ),
    );
  }
}
