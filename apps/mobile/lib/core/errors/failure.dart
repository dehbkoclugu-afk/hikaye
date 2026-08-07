/// Uygulama hataları. Kullanıcıya ASLA "500 Internal Server Error" gösterilmez;
/// her hatanın hikâye diliyle yazılmış bir karşılığı vardır.
sealed class AppFailure implements Exception {
  const AppFailure();

  /// Sunucu hata kodundan (packages/app_contracts) domain hatasına çevirir.
  factory AppFailure.fromCode(String code, Map<String, dynamic> details, String message) {
    return switch (code) {
      'UNAUTHENTICATED' => const AuthenticationFailure(),
      'SESSION_STATE_CONFLICT' => StoryStateConflictFailure(
          serverStateVersion: details['serverStateVersion'] as int? ?? 0,
          serverTurnNumber: details['serverTurnNumber'] as int? ?? 0,
        ),
      'DAILY_QUOTA_EXCEEDED' => DailyQuotaFailure(
          resetsAt: DateTime.tryParse(details['resetsAt'] as String? ?? ''),
        ),
      'INSUFFICIENT_CRYSTALS' => const InsufficientCrystalsFailure(),
      'PREMIUM_REQUIRED' => const PremiumRequiredFailure(),
      'CONTENT_BLOCKED' => ContentBlockedFailure(
          message,
          isCrisisFlow: details['flow'] == 'self_harm',
        ),
      'RATE_LIMITED' => const RateLimitedFailure(),
      'AI_GENERATION_FAILED' => AiGenerationFailure(
          canRetry: details['canRetry'] as bool? ?? true,
          requestId: details['requestId'] as String?,
        ),
      _ => UnknownFailure(message),
    };
  }

  /// Aynı idempotency anahtarıyla tekrar denemek güvenli mi?
  bool get isRetryable => switch (this) {
        NetworkFailure() || AiGenerationFailure() || RateLimitedFailure() => true,
        _ => false,
      };

  /// Kullanıcıya gösterilecek metin.
  String get userMessage => switch (this) {
        NetworkFailure() => 'Bağlantı kesildi. Mesajın kayıtlı, yeniden gönderebilirsin.',
        AuthenticationFailure() => 'Oturumun sona ermiş. Tekrar giriş yap.',
        StoryStateConflictFailure() =>
          'Bu hikâye başka bir cihazda devam etmiş. Güncel hâlini yükleyelim mi?',
        DailyQuotaFailure() =>
          'Bugünlük ücretsiz mesaj hakkın doldu. Yarın devam edebilir ya da abone olabilirsin.',
        InsufficientCrystalsFailure() => 'Bu sahne için yeterli kristalin yok.',
        PremiumRequiredFailure() => 'Bu hikâye abonelikle açılıyor.',
        ContentBlockedFailure(:final safeMessage) => safeMessage,
        RateLimitedFailure() => 'Biraz hızlı gidiyorsun. Birkaç saniye bekle.',
        AiGenerationFailure() => 'Sahne oluşturulamadı. Tekrar dener misin?',
        UnknownFailure() => 'Beklenmeyen bir şey oldu. Tekrar dener misin?',
      };
}

final class NetworkFailure extends AppFailure {
  const NetworkFailure();
}

final class AuthenticationFailure extends AppFailure {
  const AuthenticationFailure();
}

final class StoryStateConflictFailure extends AppFailure {
  const StoryStateConflictFailure({
    required this.serverStateVersion,
    required this.serverTurnNumber,
  });

  final int serverStateVersion;
  final int serverTurnNumber;
}

final class DailyQuotaFailure extends AppFailure {
  const DailyQuotaFailure({this.resetsAt});
  final DateTime? resetsAt;
}

final class InsufficientCrystalsFailure extends AppFailure {
  const InsufficientCrystalsFailure();
}

final class PremiumRequiredFailure extends AppFailure {
  const PremiumRequiredFailure();
}

final class ContentBlockedFailure extends AppFailure {
  const ContentBlockedFailure(this.safeMessage, {this.isCrisisFlow = false});
  final String safeMessage;
  final bool isCrisisFlow;
}

final class RateLimitedFailure extends AppFailure {
  const RateLimitedFailure();
}

final class AiGenerationFailure extends AppFailure {
  const AiGenerationFailure({required this.canRetry, this.requestId});
  final bool canRetry;
  final String? requestId;
}

final class UnknownFailure extends AppFailure {
  const UnknownFailure(this.detail);
  final String detail;
}
