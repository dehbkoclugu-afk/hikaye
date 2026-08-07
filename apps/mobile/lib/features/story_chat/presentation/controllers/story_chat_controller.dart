import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:uuid/uuid.dart';

import '../../../../core/analytics/analytics_service.dart';
import '../../../../core/errors/failure.dart';
import '../../domain/entities/story_turn.dart';
import '../../story_chat_providers.dart';
import '../state/story_chat_state.dart';

part 'story_chat_controller.g.dart';

/// Hikâye ekranının tüm davranışı burada; widget'lar karar vermez.
///
/// Üç kritik kural:
///  1. Aynı anda tek turn işlenir (çift gönderim yok).
///  2. Idempotency anahtarı mesaj başına üretilir ve YENİDEN DENEMEDE korunur.
///  3. Sunucu state'i istemciden ileriyse (başka cihaz) kullanıcıya sorulur,
///     sessizce üzerine yazılmaz.
@riverpod
class StoryChatController extends _$StoryChatController {
  final _uuid = const Uuid();

  @override
  Future<StoryChatState> build(String sessionId) async {
    final repository = ref.read(storyChatRepositoryProvider);
    final snapshot = await repository.getSession(sessionId);

    return StoryChatState(
      sessionId: snapshot.sessionId,
      turnNumber: snapshot.turnNumber,
      stateVersion: snapshot.stateVersion,
      messages: snapshot.messages,
      choices: snapshot.choices,
      dailyRemaining: snapshot.dailyRemaining,
    );
  }

  Future<void> sendInput(StoryTurnInput input) async {
    final current = state.valueOrNull;
    if (current == null || current.isGenerating) return;

    // Yönetmen kontrolleri girdi metni olmadan turn başlatır ("Bu anda kal"
    // gibi); diğer türlerde boş mesaj gönderilmez.
    final isDirectorAction = input.type == StoryInputType.directorAction;
    if (!isDirectorAction && input.text.trim().isEmpty) return;

    final pendingId = _uuid.v4();
    final idempotencyKey = _uuid.v4();

    // Yönetmen kontrolü zaman çizgisine kullanıcı mesajı olarak eklenmez.
    final optimistic = isDirectorAction
        ? null
        : StoryMessage.player(
            id: pendingId,
            text: input.text.trim(),
            inputType: input.type,
            createdAt: DateTime.now(),
          );

    state = AsyncData(
      current.copyWith(
        messages: [...current.messages, if (optimistic != null) optimistic],
        choices: const [],
        isGenerating: true,
        failure: null,
        pendingRetry: PendingTurn(input: input, idempotencyKey: idempotencyKey),
      ),
    );

    // Analitik: hangi giriş biçimi kullanılıyor? Serbest metin oranı ürünün
    // "pasif okumuyor, başrol oluyor" vaadinin doğrudan ölçüsü.
    ref.read(analyticsProvider).track(
          input.choiceId != null ? AppEvents.choiceSelected : AppEvents.customInputUsed,
          sessionId: sessionId,
          properties: {'input_type': input.type.name},
        );

    await _dispatch(input, idempotencyKey, pendingId);
  }

  /// Aynı idempotency anahtarıyla tekrar dener — sunucu ikinci kez üretim yapmaz.
  Future<void> retryLastTurn() async {
    final current = state.valueOrNull;
    final pending = current?.pendingRetry;
    if (current == null || pending == null || current.isGenerating) return;

    state = AsyncData(current.copyWith(isGenerating: true, failure: null));
    await _dispatch(pending.input, pending.idempotencyKey, null);
  }

  /// Bölüm sonu ekranı gösterildikten sonra tetikleyiciyi temizler; geri
  /// dönüldüğünde ekran tekrar açılmasın.
  void consumeEpisodeBoundary() {
    final current = state.valueOrNull;
    if (current?.pendingEpisodeBoundary == null) return;
    state = AsyncData(current!.copyWith(pendingEpisodeBoundary: null));
  }

  /// Sunucu state'i ileri gittiğinde (başka cihaz) güncel hâli yeniden yükler.
  /// Kullanıcı onaylamadan çağrılmaz — yazdığı mesaj sessizce kaybolmamalı.
  void reloadFromServer() => ref.invalidateSelf();

  Future<void> setDirectorMode(DirectorMode mode) async {
    final current = state.valueOrNull;
    if (current == null) return;
    state = AsyncData(current.copyWith(directorMode: mode));
  }

  /// "Bu anda kal" / "Hikâyeyi ilerlet" gibi kontroller: girdi olmadan turn.
  Future<void> applyDirectorControl(DirectorMode mode) async {
    final current = state.valueOrNull;
    if (current == null || current.isGenerating) return;

    state = AsyncData(current.copyWith(directorMode: mode));
    ref.read(analyticsProvider).track(
          AppEvents.directorControlUsed,
          sessionId: sessionId,
          properties: {'mode': mode.name},
        );

    await sendInput(
      const StoryTurnInput(type: StoryInputType.directorAction, text: ''),
    );
  }

  Future<void> pinMessage(String messageId) async {
    final current = state.valueOrNull;
    if (current == null) return;

    await ref.read(storyChatRepositoryProvider).pinMessage(
          sessionId: sessionId,
          messageId: messageId,
        );

    ref.read(analyticsProvider).track(AppEvents.memoryPinned, sessionId: sessionId);

    state = AsyncData(
      current.copyWith(
        messages: [
          for (final message in current.messages)
            if (message.id == messageId) message.copyWith(isPinned: true) else message,
        ],
      ),
    );
  }

  /// "Karakter bunu bilmemeliydi" raporu.
  ///
  /// Bu tablonun oranı ürünün canon sağlığının en dürüst göstergesidir:
  /// yükseliyorsa yeni hikâye eklemeden önce motor düzeltilir.
  Future<void> reportCanonIssue(String messageId, String reason) async {
    await ref.read(storyChatRepositoryProvider).reportCanonIssue(
          sessionId: sessionId,
          messageId: messageId,
          reason: reason,
        );

    ref.read(analyticsProvider).track(
          AppEvents.canonIssueReported,
          sessionId: sessionId,
          properties: {'reason': reason},
        );
  }

  Future<void> _dispatch(
    StoryTurnInput input,
    String idempotencyKey,
    String? optimisticId,
  ) async {
    final current = state.requireValue;

    try {
      final result = await ref.read(storyChatRepositoryProvider).sendTurn(
            sessionId: sessionId,
            input: input,
            clientStateVersion: current.stateVersion,
            idempotencyKey: idempotencyKey,
            directorMode: current.directorMode,
          );

      state = AsyncData(
        current.copyWith(
          messages: [
            for (final message in current.messages)
              if (message.id == optimisticId)
                message.copyWith(status: MessageStatus.sent)
              else
                message,
            ...result.messages,
          ],
          choices: result.choices,
          turnNumber: result.turnNumber,
          stateVersion: result.stateVersion,
          relationshipChanges: result.relationshipChanges,
          checkpointBanner: result.checkpointCreated,
          pendingEpisodeBoundary: result.episode,
          dailyRemaining: result.dailyRemaining,
          isGenerating: false,
          pendingRetry: null,
          // Yönetmen kontrolü tek turn için geçerlidir.
          directorMode: DirectorMode.automatic,
        ),
      );
    } on AppFailure catch (failure) {
      state = AsyncData(
        current.copyWith(
          isGenerating: false,
          failure: failure,
          messages: [
            for (final message in current.messages)
              if (message.id == optimisticId)
                message.copyWith(status: MessageStatus.failed)
              else
                message,
          ],
          // Yeniden denenebilir hatalarda pendingRetry korunur.
          pendingRetry: failure.isRetryable ? current.pendingRetry : null,
        ),
      );
    }
  }
}
