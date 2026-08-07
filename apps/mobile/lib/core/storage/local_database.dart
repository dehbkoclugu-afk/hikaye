import 'dart:io';

import 'package:drift/drift.dart';
import 'package:drift/native.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

part 'local_database.g.dart';

/// Yerel önbellek.
///
/// Amaç çevrimdışı OYNAMAK değil — tam AI hikâyesi çevrimdışı çalışamaz.
/// Amaç, bağlantı koptuğunda kullanıcının boş ekran görmemesi: önceki mesajlar,
/// karakter adları ve son bilinen oturum durumu burada durur.
///
/// Çevrimdışı YAZMA yapılmaz. Offline yazılan mesaj `queued` olarak bekler ve
/// kullanıcı onayıyla gönderilir; otomatik gönderim risklidir çünkü arada
/// sunucu state'i değişmiş olabilir.

@DataClassName('CachedMessage')
class CachedMessages extends Table {
  TextColumn get id => text()();
  TextColumn get sessionId => text()();
  TextColumn get role => text()();
  TextColumn get messageType => text()();
  TextColumn get content => text()();
  TextColumn get characterSlug => text().nullable()();
  TextColumn get characterName => text().nullable()();
  TextColumn get emotion => text().nullable()();
  TextColumn get gesture => text().nullable()();
  BoolColumn get isPinned => boolean().withDefault(const Constant(false))();
  TextColumn get memoryId => text().nullable()();
  IntColumn get sequenceIndex => integer().withDefault(const Constant(0))();
  DateTimeColumn get createdAt => dateTime()();

  @override
  Set<Column> get primaryKey => {id};
}

@DataClassName('CachedSession')
class CachedSessions extends Table {
  TextColumn get id => text()();
  TextColumn get storySlug => text()();
  IntColumn get turnNumber => integer()();
  IntColumn get stateVersion => integer()();
  DateTimeColumn get cachedAt => dateTime()();

  @override
  Set<Column> get primaryKey => {id};
}

@DataClassName('CachedCharacter')
class CachedCharacters extends Table {
  TextColumn get sessionId => text()();
  TextColumn get slug => text()();
  TextColumn get displayName => text()();

  @override
  Set<Column> get primaryKey => {sessionId, slug};
}

@DriftDatabase(tables: [CachedMessages, CachedSessions, CachedCharacters])
class LocalDatabase extends _$LocalDatabase {
  LocalDatabase() : super(_openConnection());

  /// Testler için bellek içi veritabanı.
  LocalDatabase.forTesting(super.executor);

  @override
  int get schemaVersion => 1;

  Future<List<CachedMessage>> messagesFor(String sessionId, {int limit = 100}) {
    return (select(cachedMessages)
          ..where((t) => t.sessionId.equals(sessionId))
          ..orderBy([
            (t) => OrderingTerm(expression: t.createdAt),
            (t) => OrderingTerm(expression: t.sequenceIndex),
          ])
          ..limit(limit))
        .get();
  }

  Future<void> replaceMessages(String sessionId, List<CachedMessagesCompanion> rows) {
    return transaction(() async {
      await (delete(cachedMessages)..where((t) => t.sessionId.equals(sessionId))).go();
      await batch((b) => b.insertAll(cachedMessages, rows));
    });
  }

  Future<void> appendMessages(List<CachedMessagesCompanion> rows) {
    return batch((b) => b.insertAllOnConflictUpdate(cachedMessages, rows));
  }

  Future<CachedSession?> sessionById(String sessionId) {
    return (select(cachedSessions)..where((t) => t.id.equals(sessionId))).getSingleOrNull();
  }

  Future<void> upsertSession(CachedSessionsCompanion row) {
    return into(cachedSessions).insertOnConflictUpdate(row);
  }

  /// Turn sonrası ilerleme güncellemesi.
  ///
  /// upsertSession KULLANILMAZ: hikâye adı gibi turn'de gelmeyen alanları
  /// boş değerle ezerdi.
  Future<void> updateProgress(String sessionId, int turnNumber, int stateVersion) {
    return (update(cachedSessions)..where((t) => t.id.equals(sessionId))).write(
      CachedSessionsCompanion(
        turnNumber: Value(turnNumber),
        stateVersion: Value(stateVersion),
        cachedAt: Value(DateTime.now()),
      ),
    );
  }

  Future<Map<String, String>> characterNames(String sessionId) async {
    final rows = await (select(cachedCharacters)
          ..where((t) => t.sessionId.equals(sessionId)))
        .get();
    return {for (final row in rows) row.slug: row.displayName};
  }

  Future<void> upsertCharacters(List<CachedCharactersCompanion> rows) {
    return batch((b) => b.insertAllOnConflictUpdate(cachedCharacters, rows));
  }

  Future<String?> memoryIdForMessage(String messageId) async {
    final row = await (select(cachedMessages)..where((t) => t.id.equals(messageId)))
        .getSingleOrNull();
    return row?.memoryId;
  }

  Future<void> markPinned(String messageId) {
    return (update(cachedMessages)..where((t) => t.id.equals(messageId)))
        .write(const CachedMessagesCompanion(isPinned: Value(true)));
  }

  /// Hesap silme ve çıkış: yerel kopya da gider.
  Future<void> wipe() {
    return transaction(() async {
      await delete(cachedMessages).go();
      await delete(cachedSessions).go();
      await delete(cachedCharacters).go();
    });
  }
}

LazyDatabase _openConnection() {
  return LazyDatabase(() async {
    final directory = await getApplicationDocumentsDirectory();
    return NativeDatabase.createInBackground(
      File(p.join(directory.path, 'secret_chapters.sqlite')),
    );
  });
}
