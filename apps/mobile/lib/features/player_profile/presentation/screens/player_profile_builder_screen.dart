import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../app/router/app_router.dart';
import '../../../../core/errors/failure.dart';
import '../controllers/player_profile_controller.dart';

/// Oyuncu oluşturma.
///
/// Ürün kararı: burada seçilenler kozmetik DEĞİLDİR — hepsi prompt'a girer.
/// Lore'un kullanıcı yorumlarında "kendimi hikâyede hissedemiyorum"un başlıca
/// sebebi özelleştirmenin olmamasıydı; ama görünüş tek başına yetmez.
/// Tavır, romantizmin hızı ve sınırlar sahnenin nasıl yazılacağını değiştirir.
///
/// Ekran üç adımdır. Uzun form kullanıcıyı hikâyeye başlamadan yorar.
class PlayerProfileBuilderScreen extends ConsumerStatefulWidget {
  const PlayerProfileBuilderScreen({
    required this.storySlug,
    required this.storyId,
    super.key,
  });

  final String storySlug;
  final String storyId;

  @override
  ConsumerState<PlayerProfileBuilderScreen> createState() => _State();
}

class _State extends ConsumerState<PlayerProfileBuilderScreen> {
  final _pageController = PageController();
  final _nameController = TextEditingController();

  int _step = 0;
  String _pronouns = 'o';
  String? _occupation;
  final _traits = <String>{};

  // Sınırlar. Varsayılanlar KORUMACI: kullanıcı açıkça istemeden yoğunluk artmaz.
  String _romanceLevel = 'medium';
  String _jealousyLevel = 'low';
  bool _fadeToBlack = true;
  final _blockedTopics = <String>{};

  static const _traitOptions = [
    'cesur', 'temkinli', 'alaycı', 'romantik', 'inatçı',
    'sıcak', 'mesafeli', 'meraklı', 'sadık', 'hesapçı',
  ];

  static const _topicOptions = [
    'hamilelik', 'aldatma', 'ölüm', 'hastalık',
    'aile şiddeti', 'alkol', 'iş kaybı',
  ];

  @override
  void dispose() {
    _pageController.dispose();
    _nameController.dispose();
    super.dispose();
  }

  bool get _canContinue => switch (_step) {
        0 => _nameController.text.trim().isNotEmpty,
        1 => _traits.isNotEmpty,
        _ => true,
      };

  void _next() {
    if (_step < 2) {
      setState(() => _step++);
      _pageController.animateToPage(
        _step,
        duration: const Duration(milliseconds: 250),
        curve: Curves.easeOut,
      );
    } else {
      _submit();
    }
  }

  /// Profil sunucuya bu şekilde gider. Alanların hepsi prompt'a girer:
  /// `personality` karakterlerin sana nasıl tepki vereceğini, `boundaries`
  /// sahnenin nasıl yazılacağını belirler.
  Map<String, dynamic> buildProfilePayload() => {
        'name': _nameController.text.trim(),
        'pronouns': _pronouns,
        if (_occupation != null && _occupation!.trim().isNotEmpty)
          'occupation': _occupation!.trim(),
        'personality': {'traits': _traits.toList()},
        'boundaries': {
          'romance_level': _romanceLevel,
          'jealousy_level': _jealousyLevel,
          'fade_to_black': _fadeToBlack,
          'blocked_topics': _blockedTopics.toList(),
        },
      };

  Future<void> _submit() async {
    final started = await ref
        .read(playerProfileControllerProvider(widget.storyId).notifier)
        .submit(buildProfilePayload());

    if (!mounted || started == null) return;

    // pushReplacement: kullanıcı sahneden geri gelince profil formuna değil,
    // hikâye detayına dönmeli.
    context.pushReplacement(AppRoutes.sessionPath(started.sessionId));
  }

  @override
  Widget build(BuildContext context) {
    final submission = ref.watch(playerProfileControllerProvider(widget.storyId));

    ref.listen(playerProfileControllerProvider(widget.storyId), (previous, next) {
      final error = next.error;
      if (error == null) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            error is AppFailure ? error.userMessage : 'Hikâye başlatılamadı.',
          ),
        ),
      );
    });

    return Scaffold(
      appBar: AppBar(
        title: Text('Adım ${_step + 1}/3'),
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(2),
          child: LinearProgressIndicator(value: (_step + 1) / 3, minHeight: 2),
        ),
      ),
      body: PageView(
        controller: _pageController,
        physics: const NeverScrollableScrollPhysics(),
        children: [_identityStep(), _personalityStep(), _boundariesStep()],
      ),
      bottomNavigationBar: Padding(
        padding: const EdgeInsets.all(16),
        child: FilledButton(
          onPressed: _canContinue && !submission.isLoading ? _next : null,
          child: submission.isLoading
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : Text(_step == 2 ? 'Hikâyeye başla' : 'Devam'),
        ),
      ),
    );
  }

  Widget _identityStep() {
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Text('Bu hikâyede kimsin?', style: Theme.of(context).textTheme.headlineSmall),
        const SizedBox(height: 20),
        TextField(
          controller: _nameController,
          maxLength: 24,
          onChanged: (_) => setState(() {}),
          decoration: const InputDecoration(
            labelText: 'Adın',
            helperText: 'Karakterler sana böyle seslenecek.',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 16),
        SegmentedButton<String>(
          segments: const [
            ButtonSegment(value: 'o', label: Text('o')),
            ButtonSegment(value: 'kadın', label: Text('kadın')),
            ButtonSegment(value: 'erkek', label: Text('erkek')),
          ],
          selected: {_pronouns},
          onSelectionChanged: (s) => setState(() => _pronouns = s.first),
        ),
        const SizedBox(height: 16),
        TextField(
          onChanged: (value) => _occupation = value,
          decoration: const InputDecoration(
            labelText: 'Mesleğin (isteğe bağlı)',
            helperText: 'Sahnelerde işine dair ayrıntılar geçebilir.',
            border: OutlineInputBorder(),
          ),
        ),
      ],
    );
  }

  Widget _personalityStep() {
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Text('Nasıl birisin?', style: Theme.of(context).textTheme.headlineSmall),
        const SizedBox(height: 8),
        Text(
          'En fazla üç tane seç. Karakterler sana buna göre tepki verecek.',
          style: Theme.of(context).textTheme.bodySmall,
        ),
        const SizedBox(height: 20),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final trait in _traitOptions)
              FilterChip(
                label: Text(trait),
                selected: _traits.contains(trait),
                onSelected: (selected) => setState(() {
                  if (selected && _traits.length < 3) {
                    _traits.add(trait);
                  } else {
                    _traits.remove(trait);
                  }
                }),
              ),
          ],
        ),
      ],
    );
  }

  Widget _boundariesStep() {
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Text('Sınırların', style: Theme.of(context).textTheme.headlineSmall),
        const SizedBox(height: 8),
        Text(
          'Bunları istediğin zaman ayarlardan değiştirebilirsin.',
          style: Theme.of(context).textTheme.bodySmall,
        ),
        const SizedBox(height: 20),
        _LevelPicker(
          label: 'Romantik yoğunluk',
          value: _romanceLevel,
          onChanged: (v) => setState(() => _romanceLevel = v),
        ),
        _LevelPicker(
          label: 'Kıskançlık ve drama',
          value: _jealousyLevel,
          onChanged: (v) => setState(() => _jealousyLevel = v),
        ),
        SwitchListTile(
          value: _fadeToBlack,
          onChanged: (v) => setState(() => _fadeToBlack = v),
          title: const Text('Yakın sahnelerde perde kapansın'),
          subtitle: const Text('Açıkken sahne ima düzeyinde kalır.'),
          contentPadding: EdgeInsets.zero,
        ),
        const SizedBox(height: 16),
        Text('Girilmesini istemediğin konular', style: Theme.of(context).textTheme.titleSmall),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final topic in _topicOptions)
              FilterChip(
                label: Text(topic),
                selected: _blockedTopics.contains(topic),
                onSelected: (selected) => setState(() {
                  selected ? _blockedTopics.add(topic) : _blockedTopics.remove(topic);
                }),
              ),
          ],
        ),
      ],
    );
  }
}

class _LevelPicker extends StatelessWidget {
  const _LevelPicker({
    required this.label,
    required this.value,
    required this.onChanged,
  });

  final String label;
  final String value;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: Theme.of(context).textTheme.titleSmall),
          const SizedBox(height: 8),
          SegmentedButton<String>(
            segments: const [
              ButtonSegment(value: 'low', label: Text('Az')),
              ButtonSegment(value: 'medium', label: Text('Orta')),
              ButtonSegment(value: 'high', label: Text('Yoğun')),
            ],
            selected: {value},
            showSelectedIcon: false,
            onSelectionChanged: (s) => onChanged(s.first),
          ),
        ],
      ),
    );
  }
}
