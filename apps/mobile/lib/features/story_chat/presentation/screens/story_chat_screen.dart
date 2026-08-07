import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../app/router/app_router.dart';
import '../../../../core/errors/failure.dart';
import '../../domain/entities/story_turn.dart';
import '../controllers/story_chat_controller.dart';
import '../widgets/character_strip.dart';
import '../widgets/choice_panel.dart';
import '../widgets/director_control_bar.dart';
import '../widgets/message_timeline.dart';
import '../widgets/relationship_change_overlay.dart';
import '../widgets/story_input_composer.dart';

/// Ürünün ana ekranı.
///
/// Yerleşim (docs/architecture.md ile aynı):
///   SceneBackground
///     SceneHeader
///     CharacterStrip
///     MessageTimeline          ← genişleyen alan
///     StreamingIndicator
///     SuggestedChoicePanel     ← 3 seçenek + "kendi cevabını yaz"
///     DirectorControlBar
///     StoryInputComposer
class StoryChatScreen extends ConsumerWidget {
  const StoryChatScreen({required this.sessionId, super.key});

  final String sessionId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final asyncState = ref.watch(storyChatControllerProvider(sessionId));
    final controller = ref.read(storyChatControllerProvider(sessionId).notifier);

    ref.listen(storyChatControllerProvider(sessionId), (previous, next) {
      final failure = next.valueOrNull?.failure;
      if (failure != null && failure != previous?.valueOrNull?.failure) {
        _handleFailure(context, controller, failure);
      }

      // Bölüm sınırına gelindi: hikâye burada nefes alır.
      final boundary = next.valueOrNull?.pendingEpisodeBoundary;
      if (boundary != null && boundary != previous?.valueOrNull?.pendingEpisodeBoundary) {
        controller.consumeEpisodeBoundary();
        context.push(AppRoutes.episodeSummaryPath(sessionId), extra: boundary);
      }
    });

    return Scaffold(
      body: asyncState.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (error, _) => _ErrorView(
          message: error is AppFailure ? error.userMessage : 'Hikâye yüklenemedi.',
          onRetry: () => ref.invalidate(storyChatControllerProvider(sessionId)),
        ),
        data: (state) => Stack(
          children: [
            const _SceneBackground(),
            SafeArea(
              child: Column(
                children: [
                  CharacterStrip(messages: state.messages),
                  Expanded(
                    child: MessageTimeline(
                      messages: state.messages,
                      isGenerating: state.isGenerating,
                      onPinMessage: controller.pinMessage,
                      onReportMessage: controller.reportCanonIssue,
                    ),
                  ),
                  if (state.shouldWarnQuota)
                    _QuotaBanner(remaining: state.dailyRemaining!),
                  if (state.choices.isNotEmpty && !state.isGenerating)
                    ChoicePanel(
                      choices: state.choices,
                      onSelected: (choice) =>
                          controller.sendInput(StoryTurnInput.choice(choice)),
                    ),
                  DirectorControlBar(
                    current: state.directorMode,
                    enabled: state.canSend,
                    onSelected: controller.applyDirectorControl,
                  ),
                  StoryInputComposer(
                    enabled: state.canSend,
                    onSubmit: controller.sendInput,
                  ),
                ],
              ),
            ),
            if (state.relationshipChanges.any((c) => c.isMeaningful))
              RelationshipChangeOverlay(changes: state.relationshipChanges),
          ],
        ),
      ),
    );
  }

  void _handleFailure(
    BuildContext context,
    StoryChatController controller,
    AppFailure failure,
  ) {
    switch (failure) {
      // Başka cihazda ilerlemiş: sessizce üzerine yazmayız, kullanıcıya sorarız.
      case StoryStateConflictFailure():
        showDialog<void>(
          context: context,
          builder: (context) => AlertDialog(
            title: const Text('Hikâye başka bir yerde devam etmiş'),
            content: Text(failure.userMessage),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('Vazgeç'),
              ),
              FilledButton(
                onPressed: () {
                  Navigator.pop(context);
                  controller.reloadFromServer();
                },
                child: const Text('Güncel hâlini yükle'),
              ),
            ],
          ),
        );

      case DailyQuotaFailure() || PremiumRequiredFailure() || InsufficientCrystalsFailure():
        // Paywall'ı hikâyenin ortasında değil, sahne sonunda göster.
        context.push(AppRoutes.paywall, extra: failure);

      case ContentBlockedFailure(:final isCrisisFlow):
        showDialog<void>(
          context: context,
          builder: (context) => AlertDialog(
            content: Text(failure.userMessage),
            actions: [
              if (isCrisisFlow)
                TextButton(
                  onPressed: () => context.push(AppRoutes.support),
                  child: const Text('Destek kaynakları'),
                ),
              FilledButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('Devam et'),
              ),
            ],
          ),
        );

      default:
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(failure.userMessage),
            action: failure.isRetryable
                ? SnackBarAction(
                    label: 'Tekrar dene',
                    onPressed: controller.retryLastTurn,
                  )
                : null,
          ),
        );
    }
  }
}

class _SceneBackground extends StatelessWidget {
  const _SceneBackground();

  @override
  Widget build(BuildContext context) {
    return const DecoratedBox(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0xFF171018), Color(0xFF0C0A0F)],
        ),
      ),
      child: SizedBox.expand(),
    );
  }
}

class _QuotaBanner extends StatelessWidget {
  const _QuotaBanner({required this.remaining});

  final int remaining;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
      color: Colors.amber.withValues(alpha: 0.12),
      child: Text(
        'Bugün $remaining mesaj hakkın kaldı.',
        style: Theme.of(context).textTheme.bodySmall,
      ),
    );
  }
}

class _ErrorView extends StatelessWidget {
  const _ErrorView({required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(message, textAlign: TextAlign.center),
          const SizedBox(height: 16),
          FilledButton(onPressed: onRetry, child: const Text('Tekrar dene')),
        ],
      ),
    );
  }
}
