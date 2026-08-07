import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:sentry_flutter/sentry_flutter.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'app/app.dart';
import 'core/config/environment.dart';

/// Uygulama başlangıcı.
///
/// Not: burada OpenAI istemcisi YOKTUR ve olamaz. Mobil uygulamanın bildiği
/// tek arka uç kendi Supabase projemizdir; model çağrıları Edge Function
/// içinde yapılır.
Future<void> bootstrap() async {
  WidgetsFlutterBinding.ensureInitialized();

  await Supabase.initialize(
    url: Environment.supabaseUrl,
    anonKey: Environment.supabaseAnonKey,
    authOptions: const FlutterAuthClientOptions(autoRefreshToken: true),
  );

  await SentryFlutter.init(
    (options) {
      options.dsn = Environment.sentryDsn;
      options.environment = Environment.name;
      options.tracesSampleRate = Environment.isProduction ? 0.1 : 1.0;
      // Kullanıcının hikâye metni hata raporlarına gitmez.
      options.sendDefaultPii = false;
      options.beforeSend = (event, hint) => _scrubStoryContent(event);
    },
    appRunner: () => runApp(const ProviderScope(child: SecretChaptersApp())),
  );
}

SentryEvent? _scrubStoryContent(SentryEvent event) {
  final scrubbed = event.extra?..removeWhere(
      (key, _) => const {'player_input', 'narration', 'content'}.contains(key),
    );
  return event.copyWith(extra: scrubbed);
}
