import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Zaman çizgisi ve alternatif yollar.
///
/// Kritik ürün vaadi: geri dönmek İLERLEMENİ SİLMEZ. Alternatif seçim yeni bir
/// yol açar; eski yol olduğu gibi durur ve istediğin an ona dönebilirsin.
/// Bu ekran o güveni görünür kılar.
class BranchTimelineScreen extends ConsumerWidget {
  const BranchTimelineScreen({required this.sessionId, super.key});

  final String sessionId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Scaffold(
      appBar: AppBar(title: const Text('Zaman çizgisi')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            color: Theme.of(context).colorScheme.surfaceContainerHighest,
            child: const Padding(
              padding: EdgeInsets.all(14),
              child: Text(
                'Bir kontrol noktasına dönüp farklı bir seçim yapabilirsin. '
                'Şu anki yolun silinmez — iki yolu da oynayabilirsin.',
              ),
            ),
          ),
          const SizedBox(height: 16),
          // TODO(sprint-6): story-checkpoint GET ile besle.
          const _CheckpointTile(label: 'Sözleşme', turnNumber: 8, branchCount: 0),
          const _CheckpointTile(label: 'Asansör', turnNumber: 14, branchCount: 1),
          const _CheckpointTile(label: 'Aile Yemeği', turnNumber: 27, branchCount: 0),
        ],
      ),
    );
  }
}

class _CheckpointTile extends StatelessWidget {
  const _CheckpointTile({
    required this.label,
    required this.turnNumber,
    required this.branchCount,
  });

  final String label;
  final int turnNumber;
  final int branchCount;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: ListTile(
        leading: const Icon(Icons.bookmark_outline),
        title: Text(label),
        subtitle: Text(
          branchCount > 0
              ? '$turnNumber. mesaj · $branchCount alternatif yol açık'
              : '$turnNumber. mesaj',
        ),
        trailing: TextButton(
          onPressed: () {}, // TODO(sprint-6): story-branch
          child: const Text('Farklı dene'),
        ),
      ),
    );
  }
}
