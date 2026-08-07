import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/analytics/analytics_service.dart';
import '../../domain/story_summary.dart';
import '../controllers/discovery_controller.dart';
import '../widgets/story_card.dart';

/// Netflix tarzı keşif ekranı.
///
/// İlk satır her zaman "Devam ettiklerin": kullanıcı uygulamayı açtığında
/// en olası niyeti yeni hikâye aramak değil, bıraktığı yere dönmektir.
class DiscoveryScreen extends ConsumerWidget {
  const DiscoveryScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final asyncStories = ref.watch(discoveryControllerProvider);

    return Scaffold(
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(discoveryControllerProvider.future),
        child: asyncStories.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (error, _) => const Center(child: Text('Hikâyeler yüklenemedi.')),
          data: (stories) {
            final inProgress = stories.where((s) => s.isInProgress).toList();
            final fresh = stories.where((s) => !s.isInProgress).toList();

            return CustomScrollView(
              slivers: [
                const SliverAppBar.large(title: Text('Secret Chapters')),
                if (inProgress.isNotEmpty) ...[
                  const _SectionHeader('Devam ettiklerin'),
                  _StoryRow(stories: inProgress, onTap: (s) => _open(context, ref, s)),
                ],
                const _SectionHeader('Yeni bir hikâyeye başla'),
                _StoryGrid(stories: fresh, onTap: (s) => _open(context, ref, s)),
              ],
            );
          },
        ),
      ),
    );
  }

  void _open(BuildContext context, WidgetRef ref, StorySummary story) {
    ref.read(analyticsProvider).track(
          AppEvents.storyDetailOpened,
          sessionId: story.activeSessionId,
          properties: {
            'story_slug': story.slug,
            'is_premium': story.isPremium,
            'in_progress': story.isInProgress,
          },
        );

    // Devam eden oturum varsa doğrudan sahneye; yoksa detay ekranına.
    if (story.activeSessionId != null) {
      context.push('/session/${story.activeSessionId}');
    } else {
      context.push('/story/${story.slug}');
    }
  }
}

class _SectionHeader extends StatelessWidget {
  const _SectionHeader(this.title);
  final String title;

  @override
  Widget build(BuildContext context) {
    return SliverToBoxAdapter(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 20, 16, 8),
        child: Text(title, style: Theme.of(context).textTheme.titleMedium),
      ),
    );
  }
}

class _StoryRow extends StatelessWidget {
  const _StoryRow({required this.stories, required this.onTap});
  final List<StorySummary> stories;
  final void Function(StorySummary) onTap;

  @override
  Widget build(BuildContext context) {
    return SliverToBoxAdapter(
      child: SizedBox(
        height: 220,
        child: ListView.separated(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          itemCount: stories.length,
          separatorBuilder: (_, __) => const SizedBox(width: 12),
          itemBuilder: (context, index) => SizedBox(
            width: 150,
            child: StoryCard(story: stories[index], onTap: () => onTap(stories[index])),
          ),
        ),
      ),
    );
  }
}

class _StoryGrid extends StatelessWidget {
  const _StoryGrid({required this.stories, required this.onTap});
  final List<StorySummary> stories;
  final void Function(StorySummary) onTap;

  @override
  Widget build(BuildContext context) {
    return SliverPadding(
      padding: const EdgeInsets.all(16),
      sliver: SliverGrid(
        gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
          crossAxisCount: 2,
          childAspectRatio: 0.62,
          crossAxisSpacing: 12,
          mainAxisSpacing: 12,
        ),
        delegate: SliverChildBuilderDelegate(
          (context, index) => StoryCard(
            story: stories[index],
            onTap: () => onTap(stories[index]),
          ),
          childCount: stories.length,
        ),
      ),
    );
  }
}
