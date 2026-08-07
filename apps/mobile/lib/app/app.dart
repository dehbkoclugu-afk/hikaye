import 'package:flutter/material.dart';

import 'router/app_router.dart';
import 'theme/app_theme.dart';

class SecretChaptersApp extends StatefulWidget {
  const SecretChaptersApp({super.key});

  @override
  State<SecretChaptersApp> createState() => _SecretChaptersAppState();
}

class _SecretChaptersAppState extends State<SecretChaptersApp> {
  late final _router = createRouter();

  @override
  Widget build(BuildContext context) {
    return MaterialApp.router(
      title: 'Secret Chapters',
      debugShowCheckedModeBanner: false,
      routerConfig: _router,
      theme: AppTheme.dark,
      // Ürün karanlık temada yaşar: akşam okunan bir dizi.
      themeMode: ThemeMode.dark,
    );
  }
}
