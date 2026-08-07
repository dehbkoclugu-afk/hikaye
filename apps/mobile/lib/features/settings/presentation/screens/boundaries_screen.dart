import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../controllers/boundaries_controller.dart';

/// Sınırlar.
///
/// Buradaki her ayar prompt'a girer ve bir sonraki mesajdan itibaren geçerli
/// olur. Kullanıcıya bunu açıkça söyleriz: ayarın ne zaman etkileneceğini
/// bilmemek güvensizlik yaratır.
class BoundariesScreen extends ConsumerWidget {
  const BoundariesScreen({super.key});

  static const _topicOptions = [
    'hamilelik',
    'aldatma',
    'ölüm',
    'hastalık',
    'aile şiddeti',
    'alkol',
    'iş kaybı',
  ];

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final asyncBoundaries = ref.watch(boundariesControllerProvider);
    final controller = ref.read(boundariesControllerProvider.notifier);

    return Scaffold(
      appBar: AppBar(title: const Text('Sınırlarım')),
      body: asyncBoundaries.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (_, __) => const Center(child: Text('Sınırlar yüklenemedi.')),
        data: (boundaries) => ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Card(
              color: Theme.of(context).colorScheme.surfaceContainerHighest,
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Text(
                  boundaries.isEditable
                      ? 'Değişiklikler bir sonraki mesajdan itibaren geçerli olur. '
                          'Devam eden sahne yeniden yazılmaz.'
                      : 'Henüz bir hikâyeye başlamadın. Sınırlarını ilk hikâyeyi '
                          'oluştururken belirleyeceksin.',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ),
            ),
            const SizedBox(height: 20),

            _LevelPicker(
              label: 'Romantik yoğunluk',
              value: boundaries.romanceLevel,
              enabled: boundaries.isEditable,
              onChanged: (v) => controller.save(boundaries.copyWith(romanceLevel: v)),
            ),
            _LevelPicker(
              label: 'Kıskançlık ve drama',
              value: boundaries.jealousyLevel,
              enabled: boundaries.isEditable,
              onChanged: (v) => controller.save(boundaries.copyWith(jealousyLevel: v)),
            ),
            _LevelPicker(
              label: 'Çatışma ve şiddet',
              value: boundaries.violenceLevel,
              enabled: boundaries.isEditable,
              onChanged: (v) => controller.save(boundaries.copyWith(violenceLevel: v)),
            ),

            SwitchListTile(
              value: boundaries.fadeToBlack,
              onChanged: boundaries.isEditable
                  ? (v) => controller.save(boundaries.copyWith(fadeToBlack: v))
                  : null,
              title: const Text('Yakın sahnelerde perde kapansın'),
              subtitle: const Text('Açıkken sahne ima düzeyinde kalır.'),
              contentPadding: EdgeInsets.zero,
            ),

            const SizedBox(height: 20),
            Text(
              'Girilmesini istemediğin konular',
              style: Theme.of(context).textTheme.titleSmall,
            ),
            const SizedBox(height: 4),
            Text(
              'Seçtiğin konular hikâyede hiç açılmaz.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final topic in _topicOptions)
                  FilterChip(
                    label: Text(topic),
                    selected: boundaries.blockedTopics.contains(topic),
                    onSelected: boundaries.isEditable
                        ? (selected) {
                            final topics = [...boundaries.blockedTopics];
                            selected ? topics.add(topic) : topics.remove(topic);
                            controller.save(boundaries.copyWith(blockedTopics: topics));
                          }
                        : null,
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _LevelPicker extends StatelessWidget {
  const _LevelPicker({
    required this.label,
    required this.value,
    required this.enabled,
    required this.onChanged,
  });

  final String label;
  final String value;
  final bool enabled;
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
            onSelectionChanged: enabled ? (s) => onChanged(s.first) : null,
          ),
        ],
      ),
    );
  }
}
