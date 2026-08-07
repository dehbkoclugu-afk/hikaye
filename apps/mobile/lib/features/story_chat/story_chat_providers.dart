import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../core/storage/local_database.dart';
import 'data/datasources/story_chat_local_data_source.dart';
import 'data/datasources/story_chat_remote_data_source.dart';
import 'data/repositories/story_chat_repository_impl.dart';
import 'domain/repositories/story_chat_repository.dart';

/// Bağımlılık grafiği. Testlerde `overrideWith` ile sahte repository verilir;
/// controller testleri ağ veya Supabase gerektirmez.
final supabaseClientProvider = Provider<SupabaseClient>(
  (ref) => Supabase.instance.client,
);

final localDatabaseProvider = Provider<LocalDatabase>((ref) {
  final database = LocalDatabase();
  ref.onDispose(database.close);
  return database;
});

final storyChatRemoteDataSourceProvider = Provider<StoryChatRemoteDataSource>(
  (ref) => StoryChatRemoteDataSource(ref.watch(supabaseClientProvider)),
);

final storyChatLocalDataSourceProvider = Provider<StoryChatLocalDataSource>(
  (ref) => DriftStoryChatLocalDataSource(ref.watch(localDatabaseProvider)),
);

final storyChatRepositoryProvider = Provider<StoryChatRepository>(
  (ref) => StoryChatRepositoryImpl(
    ref.watch(storyChatRemoteDataSourceProvider),
    ref.watch(storyChatLocalDataSourceProvider),
  ),
);
