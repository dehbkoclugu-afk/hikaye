import 'package:flutter/material.dart';

import '../../domain/entities/story_turn.dart';

/// Yönetmen kontrolleri.
///
/// Kullanıcı "(OOC: Kerem'i daha az kızgın yap)" gibi teknik komut yazmak
/// zorunda kalmamalı. Bu düğmeler hikâyeyi bozmaz; yalnızca sahnenin
/// temposunu değiştirir ve prompt'a tek satırlık bir talimat ekler.
class DirectorControlBar extends StatelessWidget {
  const DirectorControlBar({
    required this.current,
    required this.enabled,
    required this.onSelected,
    super.key,
  });

  final DirectorMode current;
  final bool enabled;
  final void Function(DirectorMode mode) onSelected;

  static const _controls = <DirectorMode, (String, IconData)>{
    DirectorMode.stayInMoment: ('Bu anda kal', Icons.pause_circle_outline),
    DirectorMode.progressStory: ('Hikâyeyi ilerlet', Icons.fast_forward),
    DirectorMode.increaseTension: ('Gerilimi artır', Icons.local_fire_department_outlined),
    DirectorMode.softenTone: ('Tonu yumuşat', Icons.spa_outlined),
  };

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 44,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        children: [
          for (final entry in _controls.entries)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: ActionChip(
                avatar: Icon(entry.value.$2, size: 16),
                label: Text(entry.value.$1),
                onPressed: enabled ? () => onSelected(entry.key) : null,
              ),
            ),
        ],
      ),
    );
  }
}
