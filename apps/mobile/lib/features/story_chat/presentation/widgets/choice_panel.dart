import 'package:flutter/material.dart';

import '../../domain/entities/story_turn.dart';

/// Seçenek paneli.
///
/// Kural: ücretsiz seçenek kullanıcıyı kötü, çirkin veya aptal duruma
/// düşürmez. Hiçbir seçeneğin yanında kilit veya kristal rozeti yoktur —
/// para yalnızca bonus sahne ve ekstra yoğunluk için harcanır.
class ChoicePanel extends StatelessWidget {
  const ChoicePanel({
    required this.choices,
    required this.onSelected,
    super.key,
  });

  final List<StoryChoice> choices;
  final void Function(StoryChoice choice) onSelected;

  static const _toneLabels = {
    ChoiceTone.safe: ('Güvenli', Color(0xFF7FB3A5)),
    ChoiceTone.bold: ('Cesur', Color(0xFFD98A6B)),
    ChoiceTone.vulnerable: ('Kırılgan', Color(0xFF9E8CC4)),
    ChoiceTone.unexpected: ('Beklenmedik', Color(0xFFC96C8A)),
  };

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      child: Column(
        children: [
          for (final choice in choices)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: _ChoiceTile(
                choice: choice,
                tone: _toneLabels[choice.tone]!,
                onTap: () => onSelected(choice),
              ),
            ),
        ],
      ),
    );
  }
}

class _ChoiceTile extends StatelessWidget {
  const _ChoiceTile({
    required this.choice,
    required this.tone,
    required this.onTap,
  });

  final StoryChoice choice;
  final (String, Color) tone;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: tone.$2.withValues(alpha: 0.5)),
          color: tone.$2.withValues(alpha: 0.08),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              tone.$1.toUpperCase(),
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                    color: tone.$2,
                    letterSpacing: 1.2,
                  ),
            ),
            const SizedBox(height: 4),
            Text(choice.label, style: Theme.of(context).textTheme.bodyMedium),
          ],
        ),
      ),
    );
  }
}
