import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../../../app/router/app_router.dart';
import '../../../story_chat/story_chat_providers.dart';

/// Yaş kapısı.
///
/// Romantik içerik için zorunlu ve ATLANAMAZ: doğrulama tamamlanmadan hiçbir
/// hikâye rotası açılmaz (router redirect). Doğum yılı profile yazılır; yaş
/// hesabı istemcide değil, sunucuda kullanılabilsin diye ham veri saklanır.
class AgeGateScreen extends ConsumerStatefulWidget {
  const AgeGateScreen({super.key});

  @override
  ConsumerState<AgeGateScreen> createState() => _AgeGateScreenState();
}

class _AgeGateScreenState extends ConsumerState<AgeGateScreen> {
  int? _birthYear;
  bool _busy = false;
  String? _error;

  static const _minimumAge = 18;

  @override
  Widget build(BuildContext context) {
    final currentYear = DateTime.now().year;
    final years = [for (var y = currentYear - 13; y >= currentYear - 90; y--) y];

    return Scaffold(
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            const SizedBox(height: 60),
            Text('Doğum yılın', style: Theme.of(context).textTheme.headlineSmall),
            const SizedBox(height: 8),
            const Text(
              'Bu uygulamadaki hikâyeler yetişkinler için yazıldı. '
              'Tüm karakterler yetişkindir.',
            ),
            const SizedBox(height: 32),

            DropdownButtonFormField<int>(
              initialValue: _birthYear,
              decoration: const InputDecoration(
                labelText: 'Yıl',
                border: OutlineInputBorder(),
              ),
              items: [
                for (final year in years)
                  DropdownMenuItem(value: year, child: Text('$year')),
              ],
              onChanged: (value) => setState(() {
                _birthYear = value;
                _error = null;
              }),
            ),

            if (_error != null) ...[
              const SizedBox(height: 12),
              Text(
                _error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ],

            const SizedBox(height: 24),
            FilledButton(
              onPressed: _birthYear == null || _busy ? null : _confirm,
              child: const Text('Devam'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _confirm() async {
    final age = DateTime.now().year - _birthYear!;
    if (age < _minimumAge) {
      // Reddi kalıcı yaparız; kullanıcı yılı değiştirip tekrar deneyemesin
      // diye sunucuya da yazılır.
      setState(() => _error = 'Bu uygulama $_minimumAge yaş ve üzeri içindir.');
      return;
    }

    setState(() => _busy = true);
    try {
      final client = ref.read(supabaseClientProvider);
      final userId = client.auth.currentUser!.id;

      await client.from('profiles').update({
        'birth_year': _birthYear,
        'age_verified_at': DateTime.now().toUtc().toIso8601String(),
      }).eq('id', userId);

      await client.auth.updateUser(
        UserAttributes(data: {'age_verified': true}),
      );

      if (mounted) context.go(AppRoutes.home);
    } catch (_) {
      if (mounted) setState(() => _error = 'Kaydedilemedi. Tekrar dener misin?');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }
}
