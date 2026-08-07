import 'package:supabase_flutter/supabase_flutter.dart';

import '../../../core/errors/failure.dart';
import '../domain/free_chat_message.dart';

/// Bölüm dışı serbest sohbet.
///
/// Ana hikâyeden ayrı bir uç kullanır (`story-free-chat`). Buradaki mesajlar
/// hikâye zaman çizgisine karışmaz; sahne promptunun "son 12 mesaj"
/// penceresine sızmaları hikâyeyi bozardı.
class FreeChatRepository {
  FreeChatRepository(this._client);

  final SupabaseClient _client;

  Future<List<FreeChatMessage>> history({
    required String sessionId,
    required String characterSlug,
  }) async {
    final response = await _client.functions.invoke(
      'story-free-chat',
      method: HttpMethod.get,
      queryParameters: {
        'sessionId': sessionId,
        'characterSlug': characterSlug,
      },
    );

    final data = (response.data as Map).cast<String, dynamic>();
    return [
      for (final m in (data['messages'] as List? ?? const []))
        FreeChatMessage(
          content: m['content'] as String,
          isPlayer: m['role'] == 'player',
          createdAt: DateTime.tryParse(m['createdAt'] as String? ?? '') ?? DateTime.now(),
        ),
    ];
  }

  Future<String> send({
    required String sessionId,
    required String characterSlug,
    required String message,
  }) async {
    try {
      final response = await _client.functions.invoke(
        'story-free-chat',
        body: {
          'sessionId': sessionId,
          'characterSlug': characterSlug,
          'message': message,
        },
      );

      final data = (response.data as Map).cast<String, dynamic>();
      if (data.containsKey('error')) throw _mapError(data['error']);
      return data['reply'] as String;
    } on FunctionException catch (error) {
      throw _mapError((error.details as Map<String, dynamic>?)?['error']);
    }
  }

  AppFailure _mapError(dynamic error) {
    if (error is! Map) return const NetworkFailure();
    return AppFailure.fromCode(
      error['code'] as String? ?? 'INTERNAL',
      Map<String, dynamic>.from(error['details'] as Map? ?? const {}),
      error['message'] as String? ?? '',
    );
  }
}
