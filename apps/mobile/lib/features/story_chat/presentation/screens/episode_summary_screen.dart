import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../app/router/app_router.dart';

/// Bölüm sonu.
///
/// Ürün kararı: bölüm bitince karakter YOK OLMAZ ama serbest sohbet de ana
/// hikâyenin içine karışmaz. Üç yol ayrılır:
///   1. Yeni bölüme geç      → hikâye devam eder
///   2. Karakterle konuş     → canon'a dokunmayan serbest sohbet
///   3. Alternatif yolu dene → checkpoint'ten yeni zaman çizgisi
///
/// Paywall'ı da burada gösteririz — sahnenin ortasında değil. Rakiplerin en
/// çok şikâyet edilen hatası kullanıcıyı en heyecanlı anda durdurmak.
class EpisodeSummaryScreen extends ConsumerWidget {
  const EpisodeSummaryScreen({
    required this.sessionId,
    required this.episodeTitle,
    required this.nextEpisodeTitle,
    this.nextEpisodeLocked = false,
    this.unlockCostCrystals = 0,
    super.key,
  });

  final String sessionId;
  final String episodeTitle;
  final String? nextEpisodeTitle;
  final bool nextEpisodeLocked;
  final int unlockCostCrystals;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Scaffold(
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            const SizedBox(height: 40),
            Text(
              'Bölüm tamamlandı',
              style: Theme.of(context).textTheme.labelMedium,
            ),
            const SizedBox(height: 6),
            Text(episodeTitle, style: Theme.of(context).textTheme.headlineSmall),
            const SizedBox(height: 40),

            if (nextEpisodeTitle != null)
              _Option(
                icon: Icons.play_arrow,
                title: nextEpisodeLocked
                    ? '$nextEpisodeTitle — kilidi aç'
                    : 'Sıradaki bölüm: $nextEpisodeTitle',
                subtitle: nextEpisodeLocked
                    ? '$unlockCostCrystals kristal'
                    : 'Hikâye kaldığı yerden devam eder.',
                isPrimary: true,
                onTap: () => nextEpisodeLocked
                    ? context.push(AppRoutes.paywall)
                    : context.pop(),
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
          ],
        ),
      ),
    );
  }
}

class _Option extends StatelessWidget {
  const _Option({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
    this.isPrimary = false,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;
  final bool isPrimary;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: InkWell(
        onTap: onTap,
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
              const Icon(Icons.chevron_right, size: 18),
            ],
          ),
        ),
      ),
    );
  }
}
