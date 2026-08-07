import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:secret_chapters/core/analytics/analytics_service.dart';
import 'package:secret_chapters/core/errors/failure.dart';
import 'package:secret_chapters/features/story_chat/domain/entities/story_turn.dart';
import 'package:secret_chapters/features/story_chat/domain/repositories/story_chat_repository.dart';
import 'package:secret_chapters/features/story_chat/presentation/controllers/story_chat_controller.dart';
import 'package:secret_chapters/features/story_chat/story_chat_providers.dart';

class MockStoryChatRepository extends Mock implements StoryChatRepository {}

/// Analitik testlerde ağa çıkmaz. Sahte servis, controller'ın olay
/// göndermeye çalışmasının testi düşürmediğini de doğrular.
class FakeAnalyticsService implements AnalyticsService {
  final List<String> events = [];

  @override
  void track(String event, {String? sessionId, Map<String, dynamic> properties = const {}}) {
    events.add(event);
  }

  @override
  Future<void> flush() async {}

  @override
  void dispose() {}

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

const _sessionId = 'session-1';

void main() {
  late MockStoryChatRepository repository;

  setUpAll(() {
    // mocktail any(named:) için her named argüman tipinin bir örneğini bilmeli.
    registerFallbackValue(const StoryTurnInput(type: StoryInputType.dialogue, text: ''));
    registerFallbackValue(DirectorMode.automatic);
  });

  setUp(() {
    repository = MockStoryChatRepository();

    when(() => repository.getSession(any())).thenAnswer(
      (_) async => const StorySessionSnapshot(
        sessionId: _sessionId,
        storySlug: 'contract_marriage',
        turnNumber: 3,
        stateVersion: 3,
        messages: [],
        choices: [],
      ),
    );
  });

  late FakeAnalyticsService analytics;

  ProviderContainer createContainer() {
    analytics = FakeAnalyticsService();
    final container = ProviderContainer(
      overrides: [
        storyChatRepositoryProvider.overrideWithValue(repository),
        // Supabase testlerde başlatılmaz; analitik provider'ı gerçek istemciye
        // bağlanmaya çalışırsa test düşer.
        analyticsProvider.overrideWithValue(analytics),
      ],
    );
    addTearDown(container.dispose);
    return container;
  }

  Future<StoryChatController> readyController(ProviderContainer container) async {
    await container.read(storyChatControllerProvider(_sessionId).future);
    return container.read(storyChatControllerProvider(_sessionId).notifier);
  }

  StoryTurnResult successResult({int turnNumber = 4, int stateVersion = 4}) {
    return StoryTurnResult(
      turnNumber: turnNumber,
      stateVersion: stateVersion,
      messages: [
        StoryMessage(
          id: 'm1',
          type: StoryMessageType.dialogue,
          content: 'Otur.',
          createdAt: DateTime(2026),
          characterSlug: 'kerem',
        ),
      ],
      choices: const [
        StoryChoice(
          id: 'a',
          label: 'Otur',
          tone: ChoiceTone.safe,
          inputType: StoryInputType.action,
        ),
      ],
    );
  }

  test('üretim sürerken ikinci mesaj gönderilmez', () async {
    // Ürün kuralı: kullanıcı iki kez dokunduğunda iki kez model çağrılmaz
    // (hem maliyet hem çift sahne üretimi riski).
    final completer = Completer<StoryTurnResult>();
    when(() => repository.sendTurn(
          sessionId: any(named: 'sessionId'),
          input: any(named: 'input'),
          clientStateVersion: any(named: 'clientStateVersion'),
          idempotencyKey: any(named: 'idempotencyKey'),
          directorMode: any(named: 'directorMode'),
        ),).thenAnswer((_) => completer.future);

    final container = createContainer();
    final controller = await readyController(container);

    unawaited(controller.sendInput(StoryTurnInput.dialogue('Beni neden seçtin?')));
    await controller.sendInput(StoryTurnInput.dialogue('İkinci mesaj'));

    verify(() => repository.sendTurn(
          sessionId: any(named: 'sessionId'),
          input: any(named: 'input'),
          clientStateVersion: any(named: 'clientStateVersion'),
          idempotencyKey: any(named: 'idempotencyKey'),
          directorMode: any(named: 'directorMode'),
        ),).called(1);

    completer.complete(successResult());
  });

  test('boş mesaj gönderilmez', () async {
    final container = createContainer();
    final controller = await readyController(container);

    await controller.sendInput(StoryTurnInput.dialogue('   '));

    verifyNever(() => repository.sendTurn(
          sessionId: any(named: 'sessionId'),
          input: any(named: 'input'),
          clientStateVersion: any(named: 'clientStateVersion'),
          idempotencyKey: any(named: 'idempotencyKey'),
          directorMode: any(named: 'directorMode'),
        ),);
  });

  test('başarılı turn state_version ve seçenekleri günceller', () async {
    when(() => repository.sendTurn(
          sessionId: any(named: 'sessionId'),
          input: any(named: 'input'),
          clientStateVersion: any(named: 'clientStateVersion'),
          idempotencyKey: any(named: 'idempotencyKey'),
          directorMode: any(named: 'directorMode'),
        ),).thenAnswer((_) async => successResult());

    final container = createContainer();
    final controller = await readyController(container);

    await controller.sendInput(StoryTurnInput.dialogue('Merhaba'));

    final state = container.read(storyChatControllerProvider(_sessionId)).requireValue;
    expect(state.stateVersion, 4);
    expect(state.turnNumber, 4);
    expect(state.isGenerating, isFalse);
    expect(state.choices, hasLength(1));
    expect(state.pendingRetry, isNull);
  });

  test('yeniden deneme AYNI idempotency anahtarını kullanır', () async {
    // Bu, ürünün en pahalı hatasına karşı korumadır: kopuk bağlantıda
    // yeniden gönderim ikinci bir model çağrısı ve çift sahne üretmemeli.
    final keys = <String>[];
    when(() => repository.sendTurn(
          sessionId: any(named: 'sessionId'),
          input: any(named: 'input'),
          clientStateVersion: any(named: 'clientStateVersion'),
          idempotencyKey: any(named: 'idempotencyKey'),
          directorMode: any(named: 'directorMode'),
        ),).thenAnswer((invocation) async {
      keys.add(invocation.namedArguments[#idempotencyKey] as String);
      if (keys.length == 1) throw const NetworkFailure();
      return successResult();
    });

    final container = createContainer();
    final controller = await readyController(container);

    await controller.sendInput(StoryTurnInput.dialogue('Merhaba'));
    await controller.retryLastTurn();

    expect(keys, hasLength(2));
    expect(keys.first, keys.last, reason: 'yeniden deneme yeni anahtar üretmemeli');
  });

  test('yeniden denenemeyen hatada pendingRetry temizlenir', () async {
    when(() => repository.sendTurn(
          sessionId: any(named: 'sessionId'),
          input: any(named: 'input'),
          clientStateVersion: any(named: 'clientStateVersion'),
          idempotencyKey: any(named: 'idempotencyKey'),
          directorMode: any(named: 'directorMode'),
        ),).thenThrow(const ContentBlockedFailure('Bu sahneyi böyle ilerletemem.'));

    final container = createContainer();
    final controller = await readyController(container);

    await controller.sendInput(StoryTurnInput.dialogue('...'));

    final state = container.read(storyChatControllerProvider(_sessionId)).requireValue;
    expect(state.failure, isA<ContentBlockedFailure>());
    expect(state.pendingRetry, isNull);
    expect(state.messages.last.status, MessageStatus.failed);
  });

  test('yönetmen kontrolü tek turn sonra otomatik moda döner', () async {
    when(() => repository.sendTurn(
          sessionId: any(named: 'sessionId'),
          input: any(named: 'input'),
          clientStateVersion: any(named: 'clientStateVersion'),
          idempotencyKey: any(named: 'idempotencyKey'),
          directorMode: any(named: 'directorMode'),
        ),).thenAnswer((_) async => successResult());

    final container = createContainer();
    final controller = await readyController(container);

    await controller.applyDirectorControl(DirectorMode.increaseTension);

    final state = container.read(storyChatControllerProvider(_sessionId)).requireValue;
    expect(state.directorMode, DirectorMode.automatic);
  });

  test('kota uyarısı yalnızca son 3 mesajda gösterilir', () async {
    when(() => repository.sendTurn(
          sessionId: any(named: 'sessionId'),
          input: any(named: 'input'),
          clientStateVersion: any(named: 'clientStateVersion'),
          idempotencyKey: any(named: 'idempotencyKey'),
          directorMode: any(named: 'directorMode'),
        ),).thenAnswer((_) async => successResult().copyWith(dailyRemaining: 3));

    final container = createContainer();
    final controller = await readyController(container);
    await controller.sendInput(StoryTurnInput.dialogue('Merhaba'));

    final state = container.read(storyChatControllerProvider(_sessionId)).requireValue;
    expect(state.shouldWarnQuota, isTrue);
  });

  test('serbest metin ve hazır seçim ayrı olaylarla ölçülür', () async {
    // Bu oran ürünün "pasif okumuyor, başrol oluyor" vaadinin doğrudan
    // ölçüsü; iki girdi biçimi karışırsa metrik anlamını yitirir.
    when(() => repository.sendTurn(
          sessionId: any(named: 'sessionId'),
          input: any(named: 'input'),
          clientStateVersion: any(named: 'clientStateVersion'),
          idempotencyKey: any(named: 'idempotencyKey'),
          directorMode: any(named: 'directorMode'),
        ),).thenAnswer((_) async => successResult());

    final container = createContainer();
    final controller = await readyController(container);

    await controller.sendInput(StoryTurnInput.dialogue('kendi cümlem'));
    await controller.sendInput(
      StoryTurnInput.choice(
        const StoryChoice(
          id: 'a',
          label: 'hazır seçenek',
          tone: ChoiceTone.safe,
          inputType: StoryInputType.dialogue,
        ),
      ),
    );

    expect(analytics.events, contains('custom_input_used'));
    expect(analytics.events, contains('choice_selected'));
  });
}
