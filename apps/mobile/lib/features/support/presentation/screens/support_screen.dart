import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../domain/support_resources.dart';

/// Kriz destek kaynakları.
///
/// Buraya iki yoldan gelinir:
///   1. Moderasyon kendine zarar sinyali yakaladığında (ContentBlockedFailure)
///   2. Ayarlar'dan doğrudan
///
/// Ürün kararı: bu ekran kullanıcıyı suçlamaz, hikâyeye geri döndürmeye
/// çalışmaz ve "yapay zekâ terapisti" rolüne girmez. Tek işi, gerçek
/// yardımın nerede olduğunu göstermek.
class SupportScreen extends ConsumerWidget {
  const SupportScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final locale = Localizations.localeOf(context).languageCode;
    final resources = SupportResources.forLocale(locale);

    return Scaffold(
      appBar: AppBar(title: const Text('Destek')),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Text(
            'Zor bir andaysan yalnız değilsin.',
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: 8),
          Text(
            'Bu uygulama bir kurgu deneyimidir ve profesyonel destek yerine '
            'geçmez. Aşağıdaki hatlar gerçek insanlara ulaşır.',
            style: Theme.of(context).textTheme.bodyMedium,
          ),
          const SizedBox(height: 28),

          for (final resource in resources.lines)
            Card(
              child: ListTile(
                leading: const Icon(Icons.phone_outlined),
                title: Text(resource.name),
                subtitle: Text(resource.description),
                trailing: Text(
                  resource.number,
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                onTap: () => _call(resource.number),
              ),
            ),

          const SizedBox(height: 24),
          Card(
            color: Theme.of(context).colorScheme.surfaceContainerHighest,
            child: const Padding(
              padding: EdgeInsets.all(16),
              child: Text(
                'Acil bir tehlike varsa doğrudan acil servisi ara.\n\n'
                'Yakınında güvendiğin biri varsa ona söylemek de bir adımdır — '
                'tek başına taşımak zorunda değilsin.',
              ),
            ),
          ),

          const SizedBox(height: 16),
          Center(
            child: Text(
              resources.regionNote,
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _call(String number) async {
    final uri = Uri(scheme: 'tel', path: number.replaceAll(' ', ''));
    if (await canLaunchUrl(uri)) await launchUrl(uri);
  }
}
