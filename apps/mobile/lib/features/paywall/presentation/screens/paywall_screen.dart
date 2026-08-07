import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:purchases_flutter/purchases_flutter.dart';

import '../../../../app/router/app_router.dart';
import '../../../../core/analytics/analytics_service.dart';
import '../../../../core/errors/failure.dart';
import '../../../../core/purchases/purchase_service.dart';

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
  late final Future<Offering?> _offering;
  String? _busyProduct;

  @override
  void initState() {
    super.initState();
    _offering = PurchaseService.instance.currentOffering();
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
          FutureBuilder<Offering?>(
            future: _offering,
            builder: (context, snapshot) {
              final offering = snapshot.data;
              final weekly = offering?.weekly;
              final monthly = offering?.monthly;
              if (snapshot.connectionState == ConnectionState.waiting) {
                return const Center(child: CircularProgressIndicator());
              }
              if (offering == null) {
                return const Text(
                  'Satın alma paketleri şu anda mağazadan alınamıyor.',
                  textAlign: TextAlign.center,
                );
              }
              return Column(
                children: [
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: weekly == null || _busyProduct != null
                          ? null
                          : () => _purchase(weekly),
                      child: Text(
                        weekly == null
                            ? 'Haftalık paket mevcut değil'
                            : 'Haftalık · ${weekly.storeProduct.priceString}',
                      ),
                    ),
                  ),
                  const SizedBox(height: 8),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton(
                      onPressed: monthly == null || _busyProduct != null
                          ? null
                          : () => _purchase(monthly),
                      child: Text(
                        monthly == null
                            ? 'Aylık paket mevcut değil'
                            : 'Aylık · ${monthly.storeProduct.priceString}',
                      ),
                    ),
                  ),
                ],
              );
            },
          ),
          const SizedBox(height: 16),
          Center(
            child: TextButton(
              onPressed: PurchaseService.instance.isAvailable && _busyProduct == null
                  ? _restore
                  : null,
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

        ],
      ),
    );
  }

  Future<void> _purchase(Package package) async {
    setState(() => _busyProduct = package.storeProduct.identifier);
    ref.read(analyticsProvider).track(
      AppEvents.purchaseStarted,
      properties: {'product_id': package.storeProduct.identifier, 'kind': 'subscription'},
    );

    try {
      await PurchaseService.instance.purchasePackage(package);
      ref.read(analyticsProvider).track(
        AppEvents.purchaseCompleted,
        properties: {'product_id': package.storeProduct.identifier, 'kind': 'subscription'},
      );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Satın alma tamamlandı. Erişim doğrulanıyor.')),
        );
        context.pop();
      }
    } on PlatformException catch (error) {
      if (PurchasesErrorHelper.getErrorCode(error) != PurchasesErrorCode.purchaseCancelledError) {
        _purchaseFailed(package.storeProduct.identifier, error.code);
      }
    } catch (error) {
      _purchaseFailed(package.storeProduct.identifier, error.runtimeType.toString());
    } finally {
      if (mounted) setState(() => _busyProduct = null);
    }
  }

  Future<void> _restore() async {
    setState(() => _busyProduct = 'restore');
    try {
      await PurchaseService.instance.restore();
      ref.read(analyticsProvider).track(AppEvents.subscriptionRestored);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Satın alımlar geri yüklendi.')),
        );
      }
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Satın alımlar geri yüklenemedi.')),
        );
      }
    } finally {
      if (mounted) setState(() => _busyProduct = null);
    }
  }

  void _purchaseFailed(String productId, String reason) {
    ref.read(analyticsProvider).track(
      AppEvents.purchaseFailed,
      properties: {'product_id': productId, 'reason': reason, 'kind': 'subscription'},
    );
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Satın alma tamamlanamadı.')),
      );
    }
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
