/// Derleme zamanı ortam değişkenleri.
///
/// `flutter run --dart-define-from-file=env/development.json`
///
/// Servis anahtarları (service_role, OpenAI) BURAYA KONMAZ; istemci yalnızca
/// anon key görür ve RLS ile sınırlıdır.
abstract final class Environment {
  static const name = String.fromEnvironment('APP_ENV', defaultValue: 'development');

  static const supabaseUrl = String.fromEnvironment('SUPABASE_URL');
  static const supabaseAnonKey = String.fromEnvironment('SUPABASE_ANON_KEY');
  static const sentryDsn = String.fromEnvironment('SENTRY_DSN');
  static const revenueCatIosKey = String.fromEnvironment('REVENUECAT_PUBLIC_KEY_IOS');
  static const revenueCatAndroidKey = String.fromEnvironment('REVENUECAT_PUBLIC_KEY_ANDROID');

  static bool get isProduction => name == 'production';
  static bool get isDevelopment => name == 'development';
}
