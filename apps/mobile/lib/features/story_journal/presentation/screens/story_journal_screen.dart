import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Hikâye Defteri.
///
/// Rakiplerin en büyük şikâyeti hafıza. Bu ekranın varlık sebebi, kullanıcıya
/// "AI seni hatırlıyor" demek değil; NEYİ hatırladığını GÖSTERMEK ve yanlışsa
/// düzeltmesine izin vermektir.
class StoryJournalScreen extends ConsumerWidget {
  const StoryJournalScreen({required this.sessionId, super.key});

  final String sessionId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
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
        body: TabBarView(
          children: [
            _MemoryList(sessionId: sessionId, section: JournalSection.aboutPlayer),
            _RelationshipsTab(sessionId: sessionId),
            _SecretsTab(sessionId: sessionId),
            _MemoryList(sessionId: sessionId, section: JournalSection.importantMoments),
          ],
        ),
      ),
    );
  }
}

enum JournalSection { aboutPlayer, importantMoments }

class _MemoryList extends ConsumerWidget {
  const _MemoryList({required this.sessionId, required this.section});

  final String sessionId;
  final JournalSection section;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // TODO(sprint-4): journalControllerProvider(sessionId) ile bağla.
    return ListView(
      padding: const EdgeInsets.all(16),
      children: const [
        _MemoryTile(content: 'Kahve içmiyorsun.', isPinned: false),
        _MemoryTile(content: 'Kerem\'e babanla ilgili gerçeği söyledin.', isPinned: true),
      ],
    );
  }
}

class _MemoryTile extends StatelessWidget {
  const _MemoryTile({required this.content, required this.isPinned});

  final String content;
  final bool isPinned;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: ListTile(
        leading: isPinned ? const Icon(Icons.push_pin, size: 18) : null,
        title: Text(content),
        trailing: PopupMenuButton<String>(
          onSelected: (action) => _handle(context, action),
          itemBuilder: (context) => const [
            PopupMenuItem(value: 'edit', child: Text('Düzelt')),
            PopupMenuItem(value: 'forget', child: Text('Bunu unut')),
            PopupMenuItem(value: 'pin', child: Text('Bunu unutma')),
          ],
        ),
      ),
    );
  }

  Future<void> _handle(BuildContext context, String action) async {
    if (action != 'edit') {
      // TODO(sprint-4): correct_memory RPC.
      return;
    }

    final controller = TextEditingController(text: content);
    await showDialog<void>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Bu anıyı düzelt'),
        content: TextField(
          controller: controller,
          maxLines: 3,
          maxLength: 240,
          decoration: const InputDecoration(border: OutlineInputBorder()),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Vazgeç')),
          FilledButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Kaydet'),
          ),
        ],
      ),
    );
  }
}

class _RelationshipsTab extends ConsumerWidget {
  const _RelationshipsTab({required this.sessionId});
  final String sessionId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // Ham puan gösterilmez: "güven: yüksek" gibi bant gösterilir.
    return const Center(child: Text('İlişki durumu Sprint 4\'te bağlanacak.'));
  }
}

class _SecretsTab extends ConsumerWidget {
  const _SecretsTab({required this.sessionId});
  final String sessionId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // Yalnızca AÇILMIŞ sırlar listelenir; kalanlar "3/8 açıldı" sayacıyla
    // gösterilir. Açılmamış sırrın metni istemciye hiç gelmez.
    return const Center(child: Text('Açılan sırlar Sprint 4\'te bağlanacak.'));
  }
}
