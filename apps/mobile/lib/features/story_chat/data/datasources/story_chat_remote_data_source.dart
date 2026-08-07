import 'dart:async';

import 'package:supabase_flutter/supabase_flutter.dart';

import '../../../../core/errors/failure.dart';
import '../dto/story_turn_dto.dart';

/// Edge Function çağrıları. Mobil uygulama OpenAI'ye ASLA doğrudan bağlanmaz;
/// bu sınıfın bildiği tek adres kendi backend'imizdir.
class StoryChatRemoteDataSource {
  StoryChatRemoteDataSource(this._client);

  final SupabaseClient _client;

  Future<StoryTurnResponseDto> sendTurn({
    required String sessionId,
    required Map<String, dynamic> input,
    required int clientStateVersion,
    required String idempotencyKey,
    required String directorMode,
  }) async {
    try {
      final response = await _client.functions.invoke(
        'story-turn',
        body: {
          'sessionId': sessionId,
          'idempotencyKey': idempotencyKey,
          'input': input,
          'directorMode': directorMode,
          'clientStateVersion': clientStateVersion,
        },
      );

      final data = response.data as Map<String, dynamic>;
      if (data.containsKey('error')) throw _mapError(data['error']);

      return StoryTurnResponseDto.fromJson(data);
    } on FunctionException catch (error) {
      throw _mapError((error.details as Map<String, dynamic>?)?['error']);
    } on Exception {
      throw const NetworkFailure();
    }
  }

  /// Oturum geçmişi doğrudan tablodan okunur (RLS kullanıcıyı kendi verisine
  /// kilitler); Edge Function çağırmaya gerek yoktur.
  Future<List<Map<String, dynamic>>> fetchMessages(String sessionId, {int limit = 60}) async {
    final rows = await _client
        .from('story_messages')
        .select(
          'id, role, message_type, content, metadata, created_at, characters(slug, base_profile)',
        )
        .eq('session_id', sessionId)
        .order('created_at')
        .order('sequence_index')
        .limit(limit);

    return List<Map<String, dynamic>>.from(rows);
  }

  Future<Map<String, dynamic>> fetchSession(String sessionId) async {
    return await _client
        .from('story_sessions')
        .select('id, turn_number, state_version, stories(slug)')
        .eq('id', sessionId)
        .single();
  }

  Future<String> createBranch({required String checkpointId, String? label}) async {
    final response = await _client.functions.invoke(
      'story-branch',
      body: {'checkpointId': checkpointId, 'label': label},
    );
    return (response.data as Map<String, dynamic>)['sessionId'] as String;
  }

  Future<void> correctMemory({
    required String memoryId,
    required String action,
    String? newContent,
  }) async {
    await _client.rpc(
      'correct_memory',
      params: {
        'p_memory_id': memoryId,
        'p_action': action,
        'p_new_content': newContent,
      },
    );
  }

  Future<void> reportCanonIssue({
    required String sessionId,
    required String messageId,
    required String reason,
    String? note,
  }) async {
    // Kullanıcının "karakter bunu bilmemeliydi" raporu. Bu tablo, canon
    // kalitesinin en dürüst ölçüsüdür: oranı yükseliyorsa yeni hikâye
    // eklemeden önce motor düzeltilir.
    await _client.from('canon_reports').insert({
      'session_id': sessionId,
      'message_id': messageId,
      'reason': reason,
      'note': note,
    });
  }

  AppFailure _mapError(dynamic error) {
    if (error is! Map) return const UnknownFailure('bilinmeyen');
    return AppFailure.fromCode(
      error['code'] as String? ?? 'INTERNAL',
      Map<String, dynamic>.from(error['details'] as Map? ?? {}),
      error['message'] as String? ?? '',
    );
  }
}
