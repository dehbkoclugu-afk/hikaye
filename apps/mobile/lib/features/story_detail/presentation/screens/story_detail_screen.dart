import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../app/router/app_router.dart';
import '../../../discovery/domain/story_summary.dart';
import '../../../discovery/presentation/controllers/discovery_controller.dart';

/// Hikâye detayı — oyuncu profiline geçiş noktası.
///
/// Kancayı (shortHook) büyük gösteririz: kullanıcının "bunu oynayacak mıyım"
/// kararını veren tek cümle odur.
class StoryDetailScreen extends ConsumerWidget {
  const StoryDetailScreen({required this.slug, super.key});

  final String slug;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final asyncStories = ref.watch(discoveryControllerProvider);

    return Scaffold(
      body: asyncStories.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (_, __) => const Center(child: Text('Hikâye yüklenemedi.')),
        data: (stories) {
          final story = stories.where((s) => s.slug == slug).firstOrNull;
          if (story == null) {
            return const Center(child: Text('Bu hikâye bulunamadı.'));
          }
          return _Content(story: story);
        },
      ),
    );
  }
}

class _Content extends StatelessWidget {
  const _Content({required this.story});

  final StorySummary story;

  @override
  Widget build(BuildContext context) {
    return CustomScrollView(
      slivers: [
        SliverAppBar.large(
          expandedHeight: 280,
          flexibleSpace: FlexibleSpaceBar(
            title: Text(story.title),
            background: story.coverUrl == null
                ? const ColoredBox(color: Color(0xFF1A141C))
                : CachedNetworkImage(imageUrl: story.coverUrl!, fit: BoxFit.cover),
          ),
        ),
        SliverPadding(
          padding: const EdgeInsets.all(20),
          sliver: SliverList.list(
            children: [
              Text(
                story.shortHook,
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontStyle: FontStyle.italic,
                      height: 1.5,
                    ),
              ),
              const SizedBox(height: 16),
              Text(story.description, style: Theme.of(context).textTheme.bodyMedium),
              const SizedBox(height: 20),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final tag in story.tags) Chip(label: Text(tag)),
                ],
              ),
              const SizedBox(height: 20),
              Row(
                children: [
                  const Icon(Icons.schedule, size: 16),
                  const SizedBox(width: 6),
                  Text('~${story.estimatedMinutes} dakika'),
                  if (story.isPremium) ...[
                    const SizedBox(width: 16),
                    const Icon(Icons.workspace_premium, size: 16, color: Colors.amber),
                    const SizedBox(width: 6),
                    const Text('Abonelikle'),
                  ],
                ],
              ),
              const SizedBox(height: 28),
              FilledButton(
                onPressed: () => story.activeSessionId != null
                    ? context.push(AppRoutes.sessionPath(story.activeSessionId!))
                    : context.push('/story/${story.slug}/profile', extra: story.id),
                child: Text(story.isInProgress ? 'Devam et' : 'Başla'),
              ),
              if (story.isInProgress)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Center(
                    child: Text(
                      'Kaldığın yerden devam edeceksin.',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}
