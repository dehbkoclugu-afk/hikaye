import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../features/story_chat/story_chat_providers.dart';

/// İstemci tarafı analitik.
///
/// İki kural:
///
/// 1. **Serbest metin gönderilmez.** Kullanıcının yazdığı mesaj, karakterin
///    cevabı, anlatım — hiçbiri buraya girmez. Yalnızca olay adı ve
///    yapılandırılmış alanlar. Sunucu ayrıca `sanitize()` ile ikinci kez süzer.
///
/// 2. **Toplu gönderilir.** Her dokunuş için ağ isteği atmak pil ve veri
///    israfıdır; olaylar biriktirilip tek istekte yollanır.
///
/// Analitik hatası ASLA kullanıcının işlemini etkilemez — bütün çağrılar
/// sessizce yutulur.
class AnalyticsService {
  AnalyticsService(this._client);

  final SupabaseClient _client;

  final List<Map<String, dynamic>> _queue = [];
  Timer? _flushTimer;

  static const _batchSize = 20;
  static const _flushInterval = Duration(seconds: 20);

  void track(
    String event, {
    String? sessionId,
    Map<String, dynamic> properties = const {},
  }) {
    _queue.add({
      'event': event,
      'sessionId': sessionId,
      'properties': properties,
      'clientTs': DateTime.now().toUtc().toIso8601String(),
    });

    if (_queue.length >= _batchSize) {
      unawaited(flush());
      return;
    }

    _flushTimer ??= Timer(_flushInterval, () => unawaited(flush()));
  }

  Future<void> flush() async {
    _flushTimer?.cancel();
    _flushTimer = null;

    if (_queue.isEmpty) return;

    final batch = List<Map<String, dynamic>>.from(_queue);
    _queue.clear();

    try {
      await _client.functions.invoke('analytics-event', body: {'events': batch});
    } catch (_) {
      // Kaybolan olaylar kabul edilebilir; kuyruğu şişirip belleği
      // büyütmektense atarız. Analitik en iyi çabadır.
    }
  }

  void dispose() {
    _flushTimer?.cancel();
    unawaited(flush());
  }
}

final analyticsProvider = Provider<AnalyticsService>((ref) {
  final service = AnalyticsService(ref.watch(supabaseClientProvider));
  ref.onDispose(service.dispose);
  return service;
});

/// Olay adları sunucudaki `ANALYTICS_EVENTS` listesiyle aynı olmalı;
/// bilinmeyen adlar sunucuda sessizce düşürülür.
abstract final class AppEvents {
  static const appOpened = 'app_opened';
  static const storyImpression = 'story_impression';
  static const storyDetailOpened = 'story_detail_opened';
  static const playerProfileCreated = 'player_profile_created';
  static const choiceSelected = 'choice_selected';
  static const customInputUsed = 'custom_input_used';
  static const directorControlUsed = 'director_control_used';
  static const memoryPinned = 'memory_pinned';
  static const memoryCorrected = 'memory_corrected';
  static const canonIssueReported = 'canon_issue_reported';
  static const branchCreated = 'branch_created';
  static const paywallViewed = 'paywall_viewed';
  static const purchaseStarted = 'purchase_started';
  static const purchaseCompleted = 'purchase_completed';
  static const purchaseFailed = 'purchase_failed';
  static const subscriptionRestored = 'subscription_restored';
  static const storyAbandoned = 'story_abandoned';
}
