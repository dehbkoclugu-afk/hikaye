import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../story_chat/story_chat_providers.dart';
import '../../domain/crystal_pack.dart';

/// Kristal mağazası.
///
/// Buraya yalnızca kilitli bölüm veya ekstra satın alırken gelinir. Ana teklif
/// abonelik; kristal ikincil bir yoldur. Bu yüzden ekranın üstünde "aboneliğe
/// dahil" hatırlatması var — kullanıcıyı daha pahalı yola itmiyoruz.
class CrystalStoreScreen extends ConsumerWidget {
  const CrystalStoreScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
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
                'Kristal yalnızca bonus bölüm, sesli mesaj ve özel sahne '
                'görseli için gerekir. Hikâyenin kendisi kristalsiz de devam eder.',
              ),
            ),
          ),
          const SizedBox(height: 20),

          for (final pack in CrystalPack.packs)
            Card(
              child: ListTile(
                leading: const Icon(Icons.diamond_outlined),
                title: Text('${pack.crystals} kristal'),
                subtitle: pack.bonusLabel == null ? null : Text(pack.bonusLabel!),
                trailing: pack.isBestValue
                    ? Chip(
                        label: const Text('En avantajlı'),
                        backgroundColor:
                            Theme.of(context).colorScheme.primaryContainer,
                      )
                    : const Icon(Icons.chevron_right),
                // TODO(sprint-5): RevenueCat purchase(pack.productId).
                // Bakiye webhook ile güncellenir; istemci kendi bakiyesini yazamaz.
                onTap: () => ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(
                    content: Text('Satın alma mağaza hesabı bağlandığında açılacak.'),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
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
