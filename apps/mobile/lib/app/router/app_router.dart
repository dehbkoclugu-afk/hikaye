import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../core/errors/failure.dart';
import '../../features/checkpoints/presentation/screens/branch_timeline_screen.dart';
import '../../features/discovery/presentation/screens/discovery_screen.dart';
import '../../features/paywall/presentation/screens/paywall_screen.dart';
import '../../features/player_profile/presentation/screens/player_profile_builder_screen.dart';
import '../../features/story_chat/presentation/screens/story_chat_screen.dart';
import '../../features/story_journal/presentation/screens/story_journal_screen.dart';

/// Yönlendirme.
///
/// Deep link'ler paylaşılabilir sahne kartları için gereklidir:
///   secretchapters://story/contract_marriage
abstract final class AppRoutes {
  static const splash = '/';
  static const auth = '/auth';
  static const ageGate = '/age-gate';
  static const onboarding = '/onboarding';
  static const home = '/home';
  static const storyDetail = '/story/:slug';
  static const playerProfile = '/story/:slug/profile';
  static const session = '/session/:sessionId';
  static const journal = '/session/:sessionId/journal';
  static const timeline = '/session/:sessionId/timeline';
  static const paywall = '/paywall';
  static const support = '/support';
  static const settings = '/settings';

  static String sessionPath(String id) => '/session/$id';
  static String journalPath(String id) => '/session/$id/journal';
  static String timelinePath(String id) => '/session/$id/timeline';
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

      return null;
    },
    routes: [
      GoRoute(
        path: AppRoutes.home,
        builder: (context, state) => const DiscoveryScreen(),
      ),
      GoRoute(
        path: AppRoutes.playerProfile,
        builder: (context, state) => PlayerProfileBuilderScreen(
          storySlug: state.pathParameters['slug']!,
        ),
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
        ],
      ),
      GoRoute(
        path: AppRoutes.paywall,
        pageBuilder: (context, state) => MaterialPage(
          fullscreenDialog: true,
          child: PaywallScreen(trigger: state.extra as AppFailure?),
        ),
      ),
      // TODO(sprint-1): auth, ageGate, onboarding, storyDetail, settings, support
    ],
  );
}
