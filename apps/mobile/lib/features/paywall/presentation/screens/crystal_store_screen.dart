import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:purchases_flutter/purchases_flutter.dart';

import '../../../../core/analytics/analytics_service.dart';
import '../../../../core/purchases/purchase_service.dart';
import '../../../story_chat/story_chat_providers.dart';
import '../../domain/crystal_pack.dart';

/// Kristal mağazası.
///
/// Buraya yalnızca kilitli bölüm veya ekstra satın alırken gelinir. Ana teklif
/// abonelik; kristal ikincil bir yoldur. Bu yüzden ekranın üstünde "aboneliğe
/// dahil" hatırlatması var — kullanıcıyı daha pahalı yola itmiyoruz.
class CrystalStoreScreen extends ConsumerStatefulWidget {
  const CrystalStoreScreen({super.key});

  @override
  ConsumerState<CrystalStoreScreen> createState() => _CrystalStoreScreenState();
}

class _CrystalStoreScreenState extends ConsumerState<CrystalStoreScreen> {
  late final Future<List<StoreProduct>> _products;
  String? _busyProduct;

  @override
  void initState() {
    super.initState();
    _products = PurchaseService.instance.crystalProducts(
      CrystalPack.packs.map((pack) => pack.productId),
    );
  }

  @override
  Widget build(BuildContext context) {
    final balance = ref.watch(crystalBalanceProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Kristal'),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 16),
            child: Center(
              child: balance.when(
                loading: () => const SizedBox.shrink(),
                error: (_, __) => const SizedBox.shrink(),
                data: (value) => Text(
                  '$value',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
              ),
            ),
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Card(
            color: Theme.of(context).colorScheme.surfaceContainerHighest,
            child: const Padding(
              padding: EdgeInsets.all(14),
              child: Text(
                'Kristal yalnızca isteğe bağlı ekstra bölümler için gerekir. '
                'Ana hikâye akışı kristalsiz de devam eder.',
              ),
            ),
          ),
          const SizedBox(height: 20),
          FutureBuilder<List<StoreProduct>>(
            future: _products,
            builder: (context, snapshot) {
              if (snapshot.connectionState == ConnectionState.waiting) {
                return const Center(child: CircularProgressIndicator());
              }
              final products = {
                for (final product in snapshot.data ?? const <StoreProduct>[])
                  product.identifier: product,
              };
              return Column(
                children: [
                  for (final pack in CrystalPack.packs)
                    _packTile(pack, products[pack.productId]),
                ],
              );
            },
          ),
        ],
      ),
    );
  }

  Widget _packTile(CrystalPack pack, StoreProduct? product) {
    final subtitleParts = [
      if (pack.bonusLabel != null) pack.bonusLabel!,
      if (product != null) product.priceString else 'Mağazada mevcut değil',
    ];
    return Card(
      child: ListTile(
        leading: const Icon(Icons.diamond_outlined),
        title: Text('${pack.crystals} kristal'),
        subtitle: Text(subtitleParts.join(' · ')),
        trailing: pack.isBestValue
            ? Chip(
                label: const Text('En avantajlı'),
                backgroundColor: Theme.of(context).colorScheme.primaryContainer,
              )
            : const Icon(Icons.chevron_right),
        onTap: product == null || _busyProduct != null ? null : () => _purchase(pack, product),
      ),
    );
  }

  Future<void> _purchase(CrystalPack pack, StoreProduct product) async {
    setState(() => _busyProduct = product.identifier);
    ref.read(analyticsProvider).track(
      AppEvents.purchaseStarted,
      properties: {'product_id': product.identifier, 'kind': 'crystals'},
    );
    try {
      await PurchaseService.instance.purchaseProduct(product);
      ref.read(analyticsProvider).track(
        AppEvents.purchaseCompleted,
        properties: {'product_id': product.identifier, 'kind': 'crystals'},
      );
      ref.invalidate(crystalBalanceProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Satın alma tamamlandı. Bakiye doğrulanıyor.')),
        );
      }
    } on PlatformException catch (error) {
      if (PurchasesErrorHelper.getErrorCode(error) != PurchasesErrorCode.purchaseCancelledError) {
        _purchaseFailed(product.identifier, error.code);
      }
    } catch (error) {
      _purchaseFailed(product.identifier, error.runtimeType.toString());
    } finally {
      if (mounted) setState(() => _busyProduct = null);
    }
  }

  void _purchaseFailed(String productId, String reason) {
    ref.read(analyticsProvider).track(
      AppEvents.purchaseFailed,
      properties: {'product_id': productId, 'reason': reason, 'kind': 'crystals'},
    );
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Satın alma tamamlanamadı.')),
      );
    }
  }
}

/// Cüzdan bakiyesi. İstemci bunu yalnızca OKUR — yazma yetkisi RLS ile kapalı,
/// bakiye yalnızca RevenueCat webhook'u veya güvenli RPC ile değişir.
final crystalBalanceProvider = FutureProvider<int>((ref) async {
  final client = ref.watch(supabaseClientProvider);
  final userId = client.auth.currentUser?.id;
  if (userId == null) return 0;

  final row = await client
      .from('wallets')
      .select('crystal_balance')
      .eq('user_id', userId)
      .maybeSingle();

  return (row?['crystal_balance'] as int?) ?? 0;
});
