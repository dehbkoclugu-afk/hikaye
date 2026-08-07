import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../app/router/app_router.dart';
import '../../../../core/purchases/purchase_service.dart';
import '../../../story_chat/story_chat_providers.dart';

/// Ayarlar.
///
/// Gizlilik kararlarının kullanıcıya görünen yüzü: hafızayı görme, hikâye
/// geçmişini silme, hesabı tamamen kapatma. Bunlar "iyi niyet" değil, ürünün
/// AI hafızası tuttuğu için zorunlu karşılığı.
class SettingsScreen extends ConsumerWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Scaffold(
      appBar: AppBar(title: const Text('Ayarlar')),
      body: ListView(
        children: [
          const _SectionHeader('İçerik'),
          ListTile(
            leading: const Icon(Icons.tune),
            title: const Text('Sınırlarım'),
            subtitle: const Text('Romantik yoğunluk, drama, girilmesini istemediğin konular'),
            onTap: () => context.push(AppRoutes.boundaries),
          ),

          const _SectionHeader('Verilerim'),
          ListTile(
            leading: const Icon(Icons.menu_book_outlined),
            title: const Text('AI ne hatırlıyor?'),
            subtitle: const Text('Her hikâyenin defterini açıp düzeltebilirsin'),
            onTap: () => context.push(AppRoutes.home),
          ),
          ListTile(
            leading: const Icon(Icons.cleaning_services_outlined),
            title: const Text('Yerel önbelleği temizle'),
            subtitle: const Text('Cihazdaki kopya silinir, hikâyelerin sunucuda kalır'),
            onTap: () => _clearCache(context, ref),
          ),

          const _SectionHeader('Destek'),
          ListTile(
            leading: const Icon(Icons.favorite_border),
            title: const Text('Zor bir andaysan'),
            subtitle: const Text('Gerçek destek kaynakları'),
            onTap: () => context.push(AppRoutes.support),
          ),

          const _SectionHeader('Hesap'),
          ListTile(
            leading: const Icon(Icons.logout),
            title: const Text('Çıkış yap'),
            onTap: () => _signOut(context, ref),
          ),
          ListTile(
            leading: Icon(Icons.delete_forever, color: Theme.of(context).colorScheme.error),
            title: Text(
              'Hesabımı sil',
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
            subtitle: const Text('Tüm hikâyelerin, anıların ve profilin kalıcı olarak silinir'),
            onTap: () => _deleteAccount(context, ref),
          ),
        ],
      ),
    );
  }

  Future<void> _clearCache(BuildContext context, WidgetRef ref) async {
    await ref.read(storyChatLocalDataSourceProvider).wipe();
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Yerel kopya silindi.')),
      );
    }
  }

  Future<void> _signOut(BuildContext context, WidgetRef ref) async {
    // Çıkışta yerel kopya da gider: ortak kullanılan bir telefonda önceki
    // kullanıcının hikâyesi görünmemeli.
    await ref.read(storyChatLocalDataSourceProvider).wipe();
    await PurchaseService.instance.resetIdentity();
    await ref.read(supabaseClientProvider).auth.signOut();
    if (context.mounted) context.go(AppRoutes.auth);
  }

  Future<void> _deleteAccount(BuildContext context, WidgetRef ref) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Hesabını silmek istediğine emin misin?'),
        content: const Text(
          'Tüm hikâyelerin, açtığın sırlar, karakterlerle kurduğun ilişkiler ve '
          'AI\'nın hatırladığı her şey kalıcı olarak silinir. Bu geri alınamaz.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Vazgeç'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(context).colorScheme.error,
            ),
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Hesabımı sil'),
          ),
        ],
      ),
    );

    if (confirmed != true) return;

    try {
      // Silme SUNUCUDA yapılır: istemci kendi auth kaydını silemez ve
      // silmemelidir. Uç, ilişkili tüm satırları cascade ile kaldırır.
      await ref.read(supabaseClientProvider).functions.invoke('delete-account');
      await ref.read(storyChatLocalDataSourceProvider).wipe();
      await PurchaseService.instance.resetIdentity();
      await ref.read(supabaseClientProvider).auth.signOut();

      if (context.mounted) context.go(AppRoutes.auth);
    } catch (_) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Hesap silinemedi. Tekrar dener misin?')),
        );
      }
    }
  }
}

class _SectionHeader extends StatelessWidget {
  const _SectionHeader(this.title);
  final String title;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 24, 16, 8),
      child: Text(
        title.toUpperCase(),
        style: Theme.of(context).textTheme.labelSmall?.copyWith(letterSpacing: 1.2),
      ),
    );
  }
}
