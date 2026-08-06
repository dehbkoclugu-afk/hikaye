import 'package:flutter/material.dart';

import '../../domain/entities/story_turn.dart';

/// Üç giriş biçimi tek kutuda: konuşma, eylem, iç düşünce.
///
/// Bu ayrım ürünün kalbidir — "Hiçbir şey söylemeden telefonu elinden aldım"
/// bir diyalog değil, bir eylemdir ve AI'nın bunu farklı işlemesi gerekir.
class StoryInputComposer extends StatefulWidget {
  const StoryInputComposer({
    required this.enabled,
    required this.onSubmit,
    super.key,
  });

  final bool enabled;
  final void Function(StoryTurnInput input) onSubmit;

  @override
  State<StoryInputComposer> createState() => _StoryInputComposerState();
}

class _StoryInputComposerState extends State<StoryInputComposer> {
  final _controller = TextEditingController();
  StoryInputType _mode = StoryInputType.dialogue;

  static const _modes = {
    StoryInputType.dialogue: ('Konuş', Icons.chat_bubble_outline, 'Ne söylüyorsun?'),
    StoryInputType.action: ('Yap', Icons.directions_run, 'Ne yapıyorsun?'),
    StoryInputType.innerThought: (
      'Düşün',
      Icons.psychology_outlined,
      'Kimse duymuyor. Ne düşünüyorsun?',
    ),
  };

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _submit() {
    final text = _controller.text.trim();
    if (text.isEmpty || !widget.enabled) return;

    widget.onSubmit(StoryTurnInput(type: _mode, text: text));
    _controller.clear();
  }

  @override
  Widget build(BuildContext context) {
    final (_, __, hint) = _modes[_mode]!;

    return Padding(
      padding: EdgeInsets.only(
        left: 12,
        right: 12,
        top: 8,
        bottom: MediaQuery.viewInsetsOf(context).bottom + 12,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SegmentedButton<StoryInputType>(
            segments: [
              for (final entry in _modes.entries)
                ButtonSegment(
                  value: entry.key,
                  label: Text(entry.value.$1),
                  icon: Icon(entry.value.$2, size: 16),
                ),
            ],
            selected: {_mode},
            showSelectedIcon: false,
            onSelectionChanged: (selection) => setState(() => _mode = selection.first),
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _controller,
                  enabled: widget.enabled,
                  minLines: 1,
                  maxLines: 4,
                  maxLength: 500,
                  textInputAction: TextInputAction.send,
                  onSubmitted: (_) => _submit(),
                  decoration: InputDecoration(
                    hintText: hint,
                    counterText: '',
                    border: const OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              IconButton.filled(
                onPressed: widget.enabled ? _submit : null,
                icon: const Icon(Icons.send),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
