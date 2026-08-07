import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:go_router/go_router.dart';

import '../../../../app/router/app_router.dart';
import '../../../../core/analytics/analytics_service.dart';
import '../../../../core/errors/failure.dart';

/// Paywall.
///
/// Ürün kararları (rakip yorumlarından çıkarılan):
///  - "Doğru cevabı satın al" YOKTUR. Ücretsiz seçim kullanıcıyı kötü, çirkin
///    veya aptal duruma düşürmez.
///  - Paywall sahnenin ORTASINDA değil, sahne sonunda gösterilir.
///  - Ana teklif abonelik; kristal yalnızca pahalı ekstralar için.
class PaywallScreen extends ConsumerStatefulWidget {
  const PaywallScreen({this.trigger, super.key});

  /// Paywall'ı hangi hata tetikledi — başlık buna göre değişir.
  final AppFailure? trigger;

  @override
  ConsumerState<PaywallScreen> createState() => _PaywallScreenState();
}

class _PaywallScreenState extends ConsumerState<PaywallScreen> {
  @override
  void initState() {
    super.initState();
    // Paywall'ı NE tetikledi sorusu dönüşümün en açıklayıcı boyutu:
    // kota dolduğunda mı, kilitli bölümde mi, kristal yetmediğinde mi?
    ref.read(analyticsProvider).track(
          AppEvents.paywallViewed,
          properties: {'trigger': widget.trigger.runtimeType.toString()},
        );
  }

  @override
  Widget build(BuildContext context) {
    final trigger = widget.trigger;
    final (title, subtitle) = switch (trigger) {
      DailyQuotaFailure() => (
          'Bugünlük hakkın doldu',
          'Yarın kaldığın yerden devam edebilirsin — ya da beklemeden sürdür.',
        ),
      PremiumRequiredFailure() => (
          'Bu hikâye abonelikle açılıyor',
          'Tüm hikâyeler, sınırsız mesaj ve alternatif zaman çizgileri.',
        ),
      InsufficientCrystalsFailure() => (
          'Bu ekstra için kristal gerekiyor',
          'Hikâyenin kendisi kristalsiz de devam eder.',
        ),
      _ => ('Secret Chapters Premium', 'Hikâyeni sınırsız yaşa.'),
    };

    return Scaffold(
      appBar: AppBar(leading: const CloseButton()),
      body: ListView(
        padding: const EdgeInsets.all(24),
        children: [
          Text(title, style: Theme.of(context).textTheme.headlineSmall),
          const SizedBox(height: 8),
          Text(subtitle, style: Theme.of(context).textTheme.bodyMedium),
          const SizedBox(height: 28),

          const _Benefit(icon: Icons.all_inclusive, text: 'Sınırsız günlük mesaj'),
          const _Benefit(icon: Icons.library_books_outlined, text: 'Tüm hikâyeler ve bölümler'),
          const _Benefit(icon: Icons.psychology_outlined, text: 'Gelişmiş hafıza'),
          const _Benefit(icon: Icons.alt_route, text: 'Birden fazla zaman çizgisi'),
          const _Benefit(icon: Icons.chat_bubble_outline, text: 'Bölüm sonrası serbest sohbet'),
          const _Benefit(icon: Icons.block, text: 'Reklamsız'),

          const SizedBox(height: 28),
          FilledButton(
            onPressed: () {}, // TODO(sprint-5): RevenueCat purchase
            child: const Text('Haftalık paketi dene'),
          ),
          const SizedBox(height: 8),
          OutlinedButton(
            onPressed: () {},
            child: const Text('Aylık'),
          ),
          const SizedBox(height: 16),
          Center(
            child: TextButton(
              onPressed: () {}, // TODO(sprint-5): restorePurchases
              child: const Text('Satın alımları geri yükle'),
            ),
          ),

          if (trigger is InsufficientCrystalsFailure) ...[
            const Divider(height: 40),
            Center(
              child: TextButton.icon(
                onPressed: () => context.push(AppRoutes.crystalStore),
                icon: const Icon(Icons.diamond_outlined),
                label: const Text('Tek seferlik kristal al'),
              ),
            ),
          ],

          if (trigger is DailyQuotaFailure) ...[
            const Divider(height: 40),
            Center(
              child: TextButton.icon(
                onPressed: () {}, // TODO(sprint-5): ödüllü reklam
                icon: const Icon(Icons.play_circle_outline),
                label: const Text('Reklam izle, 5 mesaj kazan'),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _Benefit extends StatelessWidget {
  const _Benefit({required this.icon, required this.text});

  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Row(
        children: [
          Icon(icon, size: 20),
          const SizedBox(width: 12),
          Expanded(child: Text(text)),
        ],
      ),
    );
  }
}
