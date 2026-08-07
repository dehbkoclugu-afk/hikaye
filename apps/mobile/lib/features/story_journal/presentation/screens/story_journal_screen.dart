import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../domain/journal.dart';
import '../controllers/journal_controller.dart';

/// Hikâye Defteri.
///
/// Rakiplerin en büyük şikâyeti hafıza. Bu ekranın varlık sebebi kullanıcıya
/// "AI seni hatırlıyor" demek değil; NEYİ hatırladığını GÖSTERMEK ve yanlışsa
/// düzeltmesine izin vermektir.
class StoryJournalScreen extends ConsumerWidget {
  const StoryJournalScreen({required this.sessionId, super.key});

  final String sessionId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final asyncJournal = ref.watch(journalControllerProvider(sessionId));

    return DefaultTabController(
      length: 4,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Hikâye Defteri'),
          bottom: const TabBar(
            isScrollable: true,
            tabs: [
              Tab(text: 'Senin hakkında'),
              Tab(text: 'İlişkiler'),
              Tab(text: 'Sırlar'),
              Tab(text: 'Önemli anlar'),
            ],
          ),
        ),
        body: asyncJournal.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (_, __) => Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Text('Defter yüklenemedi.'),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: () => ref.invalidate(journalControllerProvider(sessionId)),
                  child: const Text('Tekrar dene'),
                ),
              ],
            ),
          ),
          data: (journal) => TabBarView(
            children: [
              _EntryList(
                sessionId: sessionId,
                entries: journal.aboutPlayer,
                emptyMessage: 'Henüz senin hakkında bir şey kaydedilmedi.',
              ),
              _RelationshipsTab(relationships: journal.relationships),
              _SecretsTab(journal: journal),
              _EntryList(
                sessionId: sessionId,
                entries: journal.importantMoments,
                emptyMessage: 'Henüz önemli bir an yok.',
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _EntryList extends ConsumerWidget {
  const _EntryList({
    required this.sessionId,
    required this.entries,
    required this.emptyMessage,
  });

  final String sessionId;
  final List<JournalEntry> entries;
  final String emptyMessage;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (entries.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Text(emptyMessage, textAlign: TextAlign.center),
        ),
      );
    }

    return ListView.builder(
      padding: const EdgeInsets.all(16),
      itemCount: entries.length,
      itemBuilder: (context, index) => _EntryTile(
        sessionId: sessionId,
        entry: entries[index],
      ),
    );
  }
}

class _EntryTile extends ConsumerWidget {
  const _EntryTile({required this.sessionId, required this.entry});

  final String sessionId;
  final JournalEntry entry;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Card(
      child: ListTile(
        leading: entry.isPinned ? const Icon(Icons.push_pin, size: 18) : null,
        title: Text(entry.content),
        subtitle: entry.turnNumber == null ? null : Text('${entry.turnNumber}. mesaj'),
        trailing: PopupMenuButton<MemoryAction>(
          onSelected: (action) => _handle(context, ref, action),
          itemBuilder: (context) => [
            const PopupMenuItem(value: MemoryAction.edit, child: Text('Düzelt')),
            const PopupMenuItem(value: MemoryAction.forget, child: Text('Bunu unut')),
            PopupMenuItem(
              value: entry.isPinned ? MemoryAction.unpin : MemoryAction.pin,
              child: Text(entry.isPinned ? 'Sabitlemeyi kaldır' : 'Bunu unutma'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _handle(BuildContext context, WidgetRef ref, MemoryAction action) async {
    final controller = ref.read(journalControllerProvider(sessionId).notifier);

    if (action != MemoryAction.edit) {
      await controller.apply(memoryId: entry.id, action: action);
      return;
    }

    final textController = TextEditingController(text: entry.content);
    final corrected = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Bu anıyı düzelt'),
        content: TextField(
          controller: textController,
          maxLines: 3,
          maxLength: 240,
          autofocus: true,
          decoration: const InputDecoration(border: OutlineInputBorder()),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Vazgeç'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, textController.text.trim()),
            child: const Text('Kaydet'),
          ),
        ],
      ),
    );

    if (corrected == null || corrected.isEmpty || corrected == entry.content) return;
    await controller.apply(
      memoryId: entry.id,
      action: MemoryAction.edit,
      content: corrected,
    );
  }
}

class _RelationshipsTab extends StatelessWidget {
  const _RelationshipsTab({required this.relationships});

  final List<JournalRelationship> relationships;

  @override
  Widget build(BuildContext context) {
    if (relationships.isEmpty) {
      return const Center(child: Text('Henüz kimseyle bir bağın yok.'));
    }

    return ListView.builder(
      padding: const EdgeInsets.all(16),
      itemCount: relationships.length,
      itemBuilder: (context, index) {
        final relationship = relationships[index];
        return Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  relationship.characterName,
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 12),
                _Band(label: 'Güven', value: relationship.trust),
                _Band(label: 'Çekim', value: relationship.attraction),
                _Band(label: 'Kırgınlık', value: relationship.resentment),
              ],
            ),
          ),
        );
      },
    );
  }
}

class _Band extends StatelessWidget {
  const _Band({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: Theme.of(context).textTheme.bodySmall),
          Text(value, style: Theme.of(context).textTheme.bodyMedium),
        ],
      ),
    );
  }
}

class _SecretsTab extends StatelessWidget {
  const _SecretsTab({required this.journal});

  final StoryJournal journal;

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          color: Theme.of(context).colorScheme.surfaceContainerHighest,
          child: ListTile(
            title: const Text('Açılan sırlar'),
            trailing: Text(
              journal.secretProgress,
              style: Theme.of(context).textTheme.titleMedium,
            ),
          ),
        ),
        const SizedBox(height: 8),
        // Açılmamış sırların METNİ istemciye hiç gelmez; yalnızca sayı bilinir.
        for (final secret in journal.revealedSecrets)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Text(secret.truth),
            ),
          ),
        if (journal.revealedSecrets.isEmpty)
          const Padding(
            padding: EdgeInsets.all(24),
            child: Text(
              'Henüz hiçbir sır açılmadı. Hikâye ilerledikçe burası dolacak.',
              textAlign: TextAlign.center,
            ),
          ),
      ],
    );
  }
}
