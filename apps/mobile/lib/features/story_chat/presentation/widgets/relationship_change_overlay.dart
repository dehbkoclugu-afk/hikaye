import 'package:flutter/material.dart';

import '../../domain/entities/story_turn.dart';

/// İlişki değişimi geri bildirimi.
///
/// Kullanıcıya "güven +4" gibi ham sayı GÖSTERMEYİZ; oyunlaştırma hissi
/// romantik tonu bozar. Yalnızca yön ve duygu gösterilir.
class RelationshipChangeOverlay extends StatelessWidget {
  const RelationshipChangeOverlay({required this.changes, super.key});

  final List<RelationshipChange> changes;

  @override
  Widget build(BuildContext context) {
    final meaningful = changes.where((c) => c.isMeaningful).toList();
    if (meaningful.isEmpty) return const SizedBox.shrink();

    return Positioned(
      top: 90,
      right: 16,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          for (final change in meaningful)
            Container(
              margin: const EdgeInsets.only(bottom: 6),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(
                color: Colors.black.withValues(alpha: 0.55),
                borderRadius: BorderRadius.circular(20),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    change.isFearDriven
                        ? Icons.warning_amber_outlined
                        : (change.isPositive ? Icons.favorite : Icons.heart_broken_outlined),
                    size: 14,
                    color: change.isFearDriven
                        ? Colors.amber
                        : (change.isPositive ? Colors.pinkAccent : Colors.blueGrey),
                  ),
                  const SizedBox(width: 6),
                  Text(
                    // Korku baskınsa "yaklaştı/uzaklaştı" yanlış olur —
                    // her hikâye aynı duygularla çalışmıyor.
                    change.isFearDriven
                        ? '${change.characterName} temkinli davranıyor'
                        : (change.isPositive
                            ? '${change.characterName} sana biraz daha yaklaştı'
                            : '${change.characterName} mesafe koydu'),
                    style: Theme.of(context).textTheme.labelSmall,
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
