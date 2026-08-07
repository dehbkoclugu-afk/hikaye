import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../app/router/app_router.dart';
import '../../domain/checkpoint.dart';
import '../controllers/timeline_controller.dart';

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
    final asyncTimeline = ref.watch(timelineControllerProvider(sessionId));

    return Scaffold(
      appBar: AppBar(title: const Text('Zaman çizgisi')),
      body: asyncTimeline.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (_, __) => const Center(child: Text('Zaman çizgisi yüklenemedi.')),
        data: (timeline) => ListView(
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
            for (final checkpoint in timeline.checkpoints)
              _CheckpointTile(sessionId: sessionId, checkpoint: checkpoint),
            if (timeline.branches.isNotEmpty) ...[
              const SizedBox(height: 24),
              Text('Açık yollar', style: Theme.of(context).textTheme.titleSmall),
              const SizedBox(height: 8),
              for (final branch in timeline.branches)
                Card(
                  child: ListTile(
                    leading: const Icon(Icons.alt_route),
                    title: Text(branch.label),
                    subtitle: Text('${branch.turnNumber}. mesaj'),
                    onTap: () => context.push(AppRoutes.sessionPath(branch.sessionId)),
                  ),
                ),
            ],
          ],
        ),
      ),
    );
  }
}

class _CheckpointTile extends ConsumerStatefulWidget {
  const _CheckpointTile({required this.sessionId, required this.checkpoint});

  final String sessionId;
  final StoryCheckpoint checkpoint;

  @override
  ConsumerState<_CheckpointTile> createState() => _CheckpointTileState();
}

class _CheckpointTileState extends ConsumerState<_CheckpointTile> {
  bool _busy = false;

  @override
  Widget build(BuildContext context) {
    final checkpoint = widget.checkpoint;

    return Card(
      child: ListTile(
        leading: Icon(checkpoint.isAuto ? Icons.bookmark_outline : Icons.bookmark),
        title: Text(checkpoint.label),
        subtitle: Text(
          checkpoint.branchCount > 0
              ? '${checkpoint.turnNumber}. mesaj · ${checkpoint.branchCount} alternatif yol açık'
              : '${checkpoint.turnNumber}. mesaj',
        ),
        trailing: _busy
            ? const SizedBox(
                width: 18,
                height: 18,
                child: CircularProgressIndicator(strokeWidth: 2),
              )
            : TextButton(
                onPressed: _createBranch,
                child: const Text('Farklı dene'),
              ),
      ),
    );
  }

  Future<void> _createBranch() async {
    setState(() => _busy = true);
    try {
      final newSessionId = await ref
          .read(timelineControllerProvider(widget.sessionId).notifier)
          .createBranch(widget.checkpoint.id, label: '${widget.checkpoint.label} — alternatif');

      if (mounted) await context.push(AppRoutes.sessionPath(newSessionId));
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Alternatif yol açılamadı. Tekrar dener misin?')),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }
}
