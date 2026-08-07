import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../core/errors/failure.dart';
import '../../features/auth/presentation/screens/age_gate_screen.dart';
import '../../features/auth/presentation/screens/auth_screen.dart';
import '../../features/checkpoints/presentation/screens/branch_timeline_screen.dart';
import '../../features/free_chat/presentation/screens/free_chat_picker_screen.dart';
import '../../features/free_chat/presentation/screens/free_chat_screen.dart';
import '../../features/discovery/presentation/screens/discovery_screen.dart';
import '../../features/paywall/presentation/screens/paywall_screen.dart';
import '../../features/player_profile/presentation/screens/player_profile_builder_screen.dart';
import '../../features/story_chat/presentation/screens/episode_summary_screen.dart';
import '../../features/story_chat/presentation/screens/story_chat_screen.dart';
import '../../features/story_detail/presentation/screens/story_detail_screen.dart';
import '../../features/settings/presentation/screens/boundaries_screen.dart';
import '../../features/settings/presentation/screens/settings_screen.dart';
import '../../features/story_journal/presentation/screens/story_journal_screen.dart';
import '../../features/support/presentation/screens/support_screen.dart';

/// Yönlendirme.
///
/// Deep link'ler paylaşılabilir sahne kartları için gereklidir:
///   secretchapters://story/contract_marriage
abstract final class AppRoutes {
  static const auth = '/auth';
  static const ageGate = '/age-gate';
  static const home = '/home';
  static const storyDetail = '/story/:slug';
  static const playerProfile = '/story/:slug/profile';
  static const session = '/session/:sessionId';
  static const journal = '/session/:sessionId/journal';
  static const timeline = '/session/:sessionId/timeline';
  static const freeChatPicker = '/session/:sessionId/chat';
  static const freeChat = '/session/:sessionId/chat/:characterSlug';
  static const episodeSummary = '/session/:sessionId/summary';
  static const paywall = '/paywall';
  static const support = '/support';
  static const settings = '/settings';
  static const boundaries = '/settings/boundaries';

  static String sessionPath(String id) => '/session/$id';
  static String journalPath(String id) => '/session/$id/journal';
  static String timelinePath(String id) => '/session/$id/timeline';
  static String freeChatPickerPath(String id) => '/session/$id/chat';
  static String freeChatPath(String id, String characterSlug) =>
      '/session/$id/chat/$characterSlug';
  static String episodeSummaryPath(String id) => '/session/$id/summary';
}

GoRouter createRouter() {
  return GoRouter(
    initialLocation: AppRoutes.home,
    redirect: (context, state) {
      final session = Supabase.instance.client.auth.currentSession;
      final location = state.matchedLocation;

      if (session == null && location != AppRoutes.auth) return AppRoutes.auth;
      if (session != null && location == AppRoutes.auth) return AppRoutes.home;

      // Yaş kapısı: romantik içerik için doğrulama tamamlanmadan hikâye açılmaz.
      final needsAgeGate = session?.user.userMetadata?['age_verified'] != true;
      final isStoryRoute = location.startsWith('/story') || location.startsWith('/session');
      if (session != null && needsAgeGate && isStoryRoute) return AppRoutes.ageGate;

      // Doğrulanmış kullanıcı yaş kapısında takılı kalmasın.
      if (session != null && !needsAgeGate && location == AppRoutes.ageGate) {
        return AppRoutes.home;
      }

      return null;
    },
    routes: [
      GoRoute(
        path: AppRoutes.auth,
        builder: (context, state) => const AuthScreen(),
      ),
      GoRoute(
        path: AppRoutes.ageGate,
        builder: (context, state) => const AgeGateScreen(),
      ),
      GoRoute(
        path: AppRoutes.home,
        builder: (context, state) => const DiscoveryScreen(),
      ),
      GoRoute(
        path: AppRoutes.settings,
        builder: (context, state) => const SettingsScreen(),
        routes: [
          GoRoute(
            path: 'boundaries',
            builder: (context, state) => const BoundariesScreen(),
          ),
        ],
      ),
      GoRoute(
        path: AppRoutes.support,
        builder: (context, state) => const SupportScreen(),
      ),
      GoRoute(
        path: AppRoutes.storyDetail,
        builder: (context, state) => StoryDetailScreen(
          slug: state.pathParameters['slug']!,
        ),
        routes: [
          GoRoute(
            path: 'profile',
            builder: (context, state) => PlayerProfileBuilderScreen(
              storySlug: state.pathParameters['slug']!,
              // Hikâye id'si detay ekranından taşınır; slug'dan tekrar sorgu
              // yapmaya gerek yok.
              storyId: state.extra! as String,
            ),
          ),
        ],
      ),
      GoRoute(
        path: AppRoutes.session,
        builder: (context, state) => StoryChatScreen(
          sessionId: state.pathParameters['sessionId']!,
        ),
        routes: [
          GoRoute(
            path: 'journal',
            builder: (context, state) => StoryJournalScreen(
              sessionId: state.pathParameters['sessionId']!,
            ),
          ),
          GoRoute(
            path: 'timeline',
            builder: (context, state) => BranchTimelineScreen(
              sessionId: state.pathParameters['sessionId']!,
            ),
          ),
          GoRoute(
            path: 'summary',
            builder: (context, state) {
              final args = (state.extra as Map<String, dynamic>?) ?? const {};
              return EpisodeSummaryScreen(
                sessionId: state.pathParameters['sessionId']!,
                episodeTitle: args['episodeTitle'] as String? ?? 'Bölüm',
                nextEpisodeTitle: args['nextEpisodeTitle'] as String?,
                nextEpisodeLocked: args['locked'] as bool? ?? false,
                unlockCostCrystals: args['cost'] as int? ?? 0,
              );
            },
          ),
          GoRoute(
            path: 'chat',
            builder: (context, state) => FreeChatPickerScreen(
              sessionId: state.pathParameters['sessionId']!,
            ),
            routes: [
              GoRoute(
                path: ':characterSlug',
                builder: (context, state) => FreeChatScreen(
                  sessionId: state.pathParameters['sessionId']!,
                  characterSlug: state.pathParameters['characterSlug']!,
                ),
              ),
            ],
          ),
        ],
      ),
      GoRoute(
        path: AppRoutes.paywall,
        pageBuilder: (context, state) => MaterialPage(
          fullscreenDialog: true,
          child: PaywallScreen(trigger: state.extra as AppFailure?),
        ),
      ),
      // TODO(sprint-2): onboarding, support (kriz kaynakları), crystalStore
    ],
  );
}
