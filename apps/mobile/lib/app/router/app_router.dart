import 'package:go_router/go_router.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../features/story_chat/presentation/screens/story_chat_screen.dart';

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
  static const settings = '/settings';
}

GoRouter createRouter() {
  return GoRouter(
    initialLocation: AppRoutes.splash,
    redirect: (context, state) {
      final session = Supabase.instance.client.auth.currentSession;
      final isAuthRoute = state.matchedLocation == AppRoutes.auth;

      if (session == null && !isAuthRoute) return AppRoutes.auth;
      if (session != null && isAuthRoute) return AppRoutes.home;
      return null;
    },
    routes: [
      GoRoute(
        path: AppRoutes.session,
        builder: (context, state) => StoryChatScreen(
          sessionId: state.pathParameters['sessionId']!,
        ),
      ),
      // TODO(sprint-1): kalan ekranlar (home, storyDetail, journal, paywall)
    ],
  );
}
