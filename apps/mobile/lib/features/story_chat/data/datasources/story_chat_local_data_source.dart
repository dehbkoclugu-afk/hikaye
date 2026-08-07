import '../../domain/entities/story_turn.dart';
import '../../domain/repositories/story_chat_repository.dart';

/// Yerel önbellek (Drift ile uygulanacak).
///
/// Çevrimdışı YAZMA yapılmaz — arada state değişmiş olabilir. Offline yazılan
/// mesaj `MessageStatus.queued` olarak bekler ve kullanıcı onayıyla gönderilir.
abstract interface class StoryChatLocalDataSource {
  StoryMessage rowToMessage(Map<String, dynamic> row);

  Future<void> cacheMessages(String sessionId, List<Map<String, dynamic>> rows);

  Future<void> appendMessages(String sessionId, List<StoryMessage> messages);

  Future<StorySessionSnapshot> readCachedSession(String sessionId);

  /// Karakter slug → görünen ad (prompt değil, UI için).
  Future<Map<String, String>> characterNames(String sessionId);

  /// Sabitlenecek anı, mesajı üreten turn üzerinden bulunur.
  Future<String?> memoryIdForMessage(String messageId);
}
