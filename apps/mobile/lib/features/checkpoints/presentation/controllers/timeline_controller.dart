import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../../story_chat/story_chat_providers.dart';
import '../../domain/checkpoint.dart';

part 'timeline_controller.g.dart';

@riverpod
class TimelineController extends _$TimelineController {
  @override
  Future<TimelineView> build(String sessionId) async {
    final client = ref.watch(supabaseClientProvider);
    final response = await client.functions.invoke(
      'story-checkpoint',
      method: HttpMethod.get,
      queryParameters: {'sessionId': sessionId},
    );

    final data = (response.data as Map).cast<String, dynamic>();
    final branches = [
      for (final b in (data['branches'] as List? ?? const []))
        StoryBranch(
          sessionId: b['sessionId'] as String,
          checkpointId: b['checkpointId'] as String,
          label: b['label'] as String? ?? 'Alternatif yol',
          turnNumber: b['turnNumber'] as int? ?? 0,
          status: b['status'] as String? ?? 'active',
        ),
    ];

    return TimelineView(
      checkpoints: [
        for (final c in (data['checkpoints'] as List? ?? const []))
          StoryCheckpoint(
            id: c['id'] as String,
            turnNumber: c['turnNumber'] as int? ?? 0,
            label: c['label'] as String? ?? 'Kontrol noktası',
            isAuto: c['isAuto'] as bool? ?? true,
            sceneSlug: c['sceneSlug'] as String?,
            branchCount:
                branches.where((b) => b.checkpointId == c['id']).length,
          ),
      ],
      branches: branches,
    );
  }

  /// Alternatif zaman çizgisi açar ve YENİ oturumun id'sini döndürür.
  ///
  /// Mevcut oturum değişmez — kullanıcı istediği an ona geri dönebilir.
  /// "Yanlış seçtim, ilerlemem gitti" durumu bu üründe yaşanmamalı.
  Future<String> createBranch(String checkpointId, {String? label}) async {
    final newSessionId = await ref
        .read(storyChatRepositoryProvider)
        .createBranch(checkpointId: checkpointId, label: label);

    ref.invalidateSelf();
    return newSessionId;
  }
}
