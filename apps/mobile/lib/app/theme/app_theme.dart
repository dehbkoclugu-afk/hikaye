import 'package:flutter/material.dart';

abstract final class AppTheme {
  static const _seed = Color(0xFF8E3B5C);

  static ThemeData get dark {
    final scheme = ColorScheme.fromSeed(
      seedColor: _seed,
      brightness: Brightness.dark,
    );

    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: const Color(0xFF0C0A0F),
      textTheme: const TextTheme(
        // Uzun okuma için satır yüksekliği yüksek tutulur.
        bodyMedium: TextStyle(fontSize: 15, height: 1.55),
        bodySmall: TextStyle(fontSize: 13, height: 1.5),
      ),
      chipTheme: ChipThemeData(
        side: BorderSide(color: scheme.outlineVariant),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      ),
    );
  }
}
