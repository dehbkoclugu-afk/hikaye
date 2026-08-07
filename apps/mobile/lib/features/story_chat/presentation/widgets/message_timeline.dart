import 'package:flutter/material.dart';

import '../../domain/entities/story_turn.dart';
import 'message_actions_sheet.dart';

/// Sahne akışı: anlatım, diyalog ve iç düşünce görsel olarak AYRIŞIR.
/// Her şey WhatsApp balonu gibi görünürse ürün mesajlaşma uygulamasına döner.
class MessageTimeline extends StatelessWidget {
  const MessageTimeline({
    required this.messages,
    required this.isGenerating,
    required this.onPinMessage,
    required this.onReportMessage,
    super.key,
  });

  final List<StoryMessage> messages;
  final bool isGenerating;
  final void Function(String messageId) onPinMessage;
  final void Function(String messageId, String reason) onReportMessage;

  @override
  Widget build(BuildContext context) {
    return ListView.builder(
      reverse: true,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      itemCount: messages.length + (isGenerating ? 1 : 0),
      itemBuilder: (context, index) {
        if (isGenerating && index == 0) return const _TypingIndicator();

        final message = messages[messages.length - 1 - (isGenerating ? index - 1 : index)];
        return GestureDetector(
          // Uzun basma → sabitle veya canon hatası bildir.
          onLongPress: message.isPlayer ? null : () => _handleLongPress(context, message),
          child: switch (message.type) {
            StoryMessageType.narration => _NarrationCard(message: message),
            StoryMessageType.innerThought => _InnerThought(message: message),
            StoryMessageType.sceneTransition => _SceneDivider(message: message),
            _ => _DialogueBubble(message: message),
          },
        );
      },
    );
  }

  Future<void> _handleLongPress(BuildContext context, StoryMessage message) async {
    final action = await showMessageActions(context, isPinned: message.isPinned);
    if (action == null) return;

    if (action == MessageAction.pin) {
      onPinMessage(message.id);
      return;
    }

    final reason = action.reportReason;
    if (reason == null) return;

    onReportMessage(message.id, reason);
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Teşekkürler — bu hikâyeyi düzeltmemize yardım ediyor.')),
      );
    }
  }
}

class _NarrationCard extends StatelessWidget {
  const _NarrationCard({required this.message});
  final StoryMessage message;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Text(
        message.content,
        style: Theme.of(context).textTheme.bodyMedium?.copyWith(
              fontStyle: FontStyle.italic,
              height: 1.6,
              color: Theme.of(context).colorScheme.onSurfaceVariant,
            ),
      ),
    );
  }
}

class _InnerThought extends StatelessWidget {
  const _InnerThought({required this.message});
  final StoryMessage message;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerRight,
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 6),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        constraints: const BoxConstraints(maxWidth: 280),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(18),
          border: Border.all(
            color: Theme.of(context).colorScheme.outline.withValues(alpha: 0.4),
            style: BorderStyle.solid,
          ),
        ),
        child: Text(
          message.content,
          style: Theme.of(context).textTheme.bodySmall?.copyWith(fontStyle: FontStyle.italic),
        ),
      ),
    );
  }
}

class _DialogueBubble extends StatelessWidget {
  const _DialogueBubble({required this.message});
  final StoryMessage message;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Align(
      alignment: message.isPlayer ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 6),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        constraints: const BoxConstraints(maxWidth: 300),
        decoration: BoxDecoration(
          color: message.isPlayer ? scheme.primaryContainer : scheme.surfaceContainerHigh,
          borderRadius: BorderRadius.circular(18),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (!message.isPlayer && message.characterName != null)
              Text(
                message.characterName!,
                style: Theme.of(context).textTheme.labelSmall,
              ),
            Text(message.content),
            if (message.gesture != null)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  message.gesture!,
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        fontStyle: FontStyle.italic,
                        color: scheme.onSurfaceVariant,
                      ),
                ),
              ),
            if (message.status == MessageStatus.failed)
              Icon(Icons.error_outline, size: 14, color: scheme.error),
            if (message.isPinned)
              const Padding(
                padding: EdgeInsets.only(top: 4),
                child: Icon(Icons.push_pin, size: 12),
              ),
          ],
        ),
      ),
    );
  }
}

class _SceneDivider extends StatelessWidget {
  const _SceneDivider({required this.message});
  final StoryMessage message;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 20),
      child: Row(
        children: [
          const Expanded(child: Divider()),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Text(
              message.content.toUpperCase(),
              style: Theme.of(context).textTheme.labelSmall?.copyWith(letterSpacing: 2),
            ),
          ),
          const Expanded(child: Divider()),
        ],
      ),
    );
  }
}

class _TypingIndicator extends StatelessWidget {
  const _TypingIndicator();

  @override
  Widget build(BuildContext context) {
    return const Padding(
      padding: EdgeInsets.symmetric(vertical: 12),
      child: Row(
        children: [
          SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)),
          SizedBox(width: 10),
          Text('yazıyor…'),
        ],
      ),
    );
  }
}
