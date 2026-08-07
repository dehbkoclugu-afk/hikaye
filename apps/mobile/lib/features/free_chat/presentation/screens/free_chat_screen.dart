import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../domain/free_chat_message.dart';
import '../controllers/free_chat_controller.dart';

/// Bölüm dışı serbest sohbet.
///
/// Sahne ekranından görsel olarak AYRIŞIR: burada seçenek yok, yönetmen
/// kontrolü yok, anlatım yok. Sadece mesajlaşma. Kullanıcı hikâyenin içinde mi
/// dışında mı olduğunu bir bakışta anlamalı.
class FreeChatScreen extends ConsumerStatefulWidget {
  const FreeChatScreen({
    required this.sessionId,
    required this.characterSlug,
    super.key,
  });

  final String sessionId;
  final String characterSlug;

  @override
  ConsumerState<FreeChatScreen> createState() => _FreeChatScreenState();
}

class _FreeChatScreenState extends ConsumerState<FreeChatScreen> {
  final _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final provider = freeChatControllerProvider(widget.sessionId, widget.characterSlug);
    final asyncState = ref.watch(provider);

    return Scaffold(
      appBar: AppBar(
        title: Text(asyncState.valueOrNull?.characterName ?? '…'),
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(28),
          child: Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(
              'Hikâye dışı sohbet — buradakiler hikâyeyi değiştirmez',
              style: Theme.of(context).textTheme.labelSmall,
            ),
          ),
        ),
      ),
      body: asyncState.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (_, __) => const Center(child: Text('Sohbet yüklenemedi.')),
        data: (state) => Column(
          children: [
            Expanded(
              child: state.messages.isEmpty
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(32),
                        child: Text(
                          '${state.characterName} ile bölüm hakkında konuşabilirsin.',
                          textAlign: TextAlign.center,
                          style: Theme.of(context).textTheme.bodyMedium,
                        ),
                      ),
                    )
                  : ListView.builder(
                      reverse: true,
                      padding: const EdgeInsets.all(16),
                      itemCount: state.messages.length + (state.isSending ? 1 : 0),
                      itemBuilder: (context, index) {
                        if (state.isSending && index == 0) {
                          return const Padding(
                            padding: EdgeInsets.symmetric(vertical: 8),
                            child: Text('yazıyor…'),
                          );
                        }
                        final offset = state.isSending ? index - 1 : index;
                        final message = state.messages[state.messages.length - 1 - offset];
                        return _Bubble(message: message);
                      },
                    ),
            ),
            if (state.errorMessage != null)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                child: Text(
                  state.errorMessage!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
            Padding(
              padding: EdgeInsets.only(
                left: 12,
                right: 12,
                bottom: MediaQuery.viewInsetsOf(context).bottom + 12,
              ),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _controller,
                      enabled: !state.isSending,
                      minLines: 1,
                      maxLines: 3,
                      maxLength: 500,
                      decoration: const InputDecoration(
                        hintText: 'Bir şey sor…',
                        counterText: '',
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                      onSubmitted: (_) => _send(provider),
                    ),
                  ),
                  const SizedBox(width: 8),
                  IconButton.filled(
                    onPressed: state.isSending ? null : () => _send(provider),
                    icon: const Icon(Icons.send),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _send(FreeChatControllerProvider provider) {
    final text = _controller.text;
    if (text.trim().isEmpty) return;
    _controller.clear();
    ref.read(provider.notifier).send(text);
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble({required this.message});

  final FreeChatMessage message;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;

    return Align(
      alignment: message.isPlayer ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 5),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        constraints: const BoxConstraints(maxWidth: 300),
        decoration: BoxDecoration(
          color: message.isPlayer ? scheme.primaryContainer : scheme.surfaceContainerHigh,
          borderRadius: BorderRadius.circular(18),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Flexible(child: Text(message.content)),
            if (message.isFailed) ...[
              const SizedBox(width: 6),
              Icon(Icons.error_outline, size: 14, color: scheme.error),
            ],
          ],
        ),
      ),
    );
  }
}
