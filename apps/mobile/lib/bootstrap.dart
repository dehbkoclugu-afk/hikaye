import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:sentry_flutter/sentry_flutter.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'app/app.dart';
import 'core/config/environment.dart';
import 'core/purchases/purchase_service.dart';

/// Uygulama başlangıcı.
///
/// Not: burada OpenAI istemcisi YOKTUR ve olamaz. Mobil uygulamanın bildiği
/// tek arka uç kendi Supabase projemizdir; model çağrıları Edge Function
/// içinde yapılır.
Future<void> bootstrap() async {
  WidgetsFlutterBinding.ensureInitialized();

  await Supabase.initialize(
    url: Environment.supabaseUrl,
    publishableKey: Environment.supabaseAnonKey,
    authOptions: const FlutterAuthClientOptions(autoRefreshToken: true),
  );

  // RevenueCat kimliği Supabase kullanıcı id'siyle aynıdır; webhook bu id ile
  // server-side entitlement ve cüzdan kaydını günceller.
  final revenueCatKey = Platform.isIOS
      ? Environment.revenueCatIosKey
      : Platform.isAndroid
          ? Environment.revenueCatAndroidKey
          : '';
  await PurchaseService.instance.configure(
    apiKey: revenueCatKey,
    appUserId: Supabase.instance.client.auth.currentUser?.id,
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
  // Sentry `extra`yı kaldırma sürecinde; mevcut SDK'da serbest anahtarları
  // beforeSend aşamasında temizlemenin geriye uyumlu yolu hâlâ bu alan.
  // ignore: deprecated_member_use
  event.extra?.removeWhere(
      (key, _) => const {'player_input', 'narration', 'content'}.contains(key),
    );
  return event;
}
