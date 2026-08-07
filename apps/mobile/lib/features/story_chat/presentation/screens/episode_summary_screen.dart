import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../app/router/app_router.dart';
import '../../../../core/errors/failure.dart';
import '../../../episodes/presentation/controllers/episode_unlock_controller.dart';
import '../../domain/entities/story_turn.dart';

/// Bölüm sonu.
///
/// Ürün kararı: bölüm bitince karakter YOK OLMAZ ama serbest sohbet de ana
/// hikâyenin içine karışmaz. Yollar burada ayrılır:
///   1. Yeni bölüme geç      → hikâye devam eder
///   2. Karakterle konuş     → canon'a dokunmayan serbest sohbet
///   3. Alternatif yolu dene → checkpoint'ten yeni zaman çizgisi
///
/// Paywall da BURADA gösterilir, sahnenin ortasında değil. Rakiplerin en çok
/// şikâyet edilen hatası kullanıcıyı en heyecanlı anda durdurmaktır.
class EpisodeSummaryScreen extends ConsumerWidget {
  const EpisodeSummaryScreen({
    required this.sessionId,
    required this.boundary,
    super.key,
  });

  final String sessionId;
  final EpisodeBoundary boundary;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final unlockState = ref.watch(episodeUnlockControllerProvider(sessionId));

    ref.listen(episodeUnlockControllerProvider(sessionId), (previous, next) {
      final error = next.error;
      if (error == null) return;

      if (error is InsufficientCrystalsFailure) {
        context.push(AppRoutes.paywall, extra: error);
        return;
      }
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            error is AppFailure ? error.userMessage : 'Bölüm açılamadı.',
          ),
        ),
      );
    });

    return Scaffold(
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            const SizedBox(height: 40),
            Text(
              boundary.isStoryEnd ? 'Hikâye tamamlandı' : 'Bölüm tamamlandı',
              style: Theme.of(context).textTheme.labelMedium,
            ),
            const SizedBox(height: 6),
            Text(
              boundary.completedTitle ?? 'Bölüm',
              style: Theme.of(context).textTheme.headlineSmall,
            ),
            const SizedBox(height: 40),

            if (boundary.nextTitle != null)
              _Option(
                icon: boundary.isLocked ? Icons.lock_outline : Icons.play_arrow,
                title: boundary.isLocked
                    ? '${boundary.nextTitle} — kilidi aç'
                    : 'Sıradaki bölüm: ${boundary.nextTitle}',
                subtitle: boundary.isLocked
                    ? '${boundary.unlockCostCrystals} kristal · abonelikte ücretsiz'
                    : 'Hikâye kaldığı yerden devam eder.',
                isPrimary: true,
                isBusy: unlockState.isLoading,
                onTap: () => boundary.isLocked ? _unlock(context, ref) : context.pop(),
              ),

            _Option(
              icon: Icons.chat_bubble_outline,
              title: 'Bölüm hakkında konuş',
              subtitle: 'Serbest sohbet. Ana hikâyeyi değiştirmez.',
              onTap: () => context.push(AppRoutes.freeChatPickerPath(sessionId)),
            ),

            _Option(
              icon: Icons.alt_route,
              title: 'Alternatif yolu dene',
              subtitle: 'Bu bölümü farklı seçimlerle yeniden oyna. '
                  'Mevcut yolun silinmez.',
              onTap: () => context.push(AppRoutes.timelinePath(sessionId)),
            ),

            _Option(
              icon: Icons.menu_book_outlined,
              title: 'Hikâye Defteri',
              subtitle: 'Neyin hatırlandığını gör, yanlışsa düzelt.',
              onTap: () => context.push(AppRoutes.journalPath(sessionId)),
            ),

            if (boundary.isStoryEnd) ...[
              const SizedBox(height: 24),
              Center(
                child: TextButton(
                  onPressed: () => context.go(AppRoutes.home),
                  child: const Text('Başka bir hikâyeye geç'),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Future<void> _unlock(BuildContext context, WidgetRef ref) async {
    final slug = boundary.nextSlug;
    if (slug == null) return;

    final unlocked = await ref
        .read(episodeUnlockControllerProvider(sessionId).notifier)
        .unlock(slug);

    // Kilit açıldıysa sahneye döneriz; bir sonraki mesaj yeni bölümü başlatır.
    if (unlocked && context.mounted) context.pop();
  }
}

class _Option extends StatelessWidget {
  const _Option({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
    this.isPrimary = false,
    this.isBusy = false,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;
  final bool isPrimary;
  final bool isBusy;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: InkWell(
        onTap: isBusy ? null : onTap,
        borderRadius: BorderRadius.circular(14),
        child: Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            color: isPrimary ? scheme.primaryContainer : scheme.surfaceContainerHigh,
          ),
          child: Row(
            children: [
              Icon(icon, size: 22),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: Theme.of(context).textTheme.titleSmall),
                    const SizedBox(height: 2),
                    Text(subtitle, style: Theme.of(context).textTheme.bodySmall),
                  ],
                ),
              ),
              if (isBusy)
                const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              else
                const Icon(Icons.chevron_right, size: 18),
            ],
          ),
        ),
      ),
    );
  }
}
