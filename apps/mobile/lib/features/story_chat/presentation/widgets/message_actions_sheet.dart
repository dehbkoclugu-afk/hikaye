import 'package:flutter/material.dart';

/// Mesaj üzerine uzun basınca açılan seçenekler.
///
/// "Karakter bunu bilmemeliydi" burada duruyor ve ürünün en dürüst kalite
/// ölçüsü bu: canon bozulduğunda tek fark eden kullanıcıdır. Raporlayamazsa
/// bir daha açmaz ve biz nedenini asla öğrenemeyiz.
enum MessageAction { pin, reportWrongMemory, reportKnewSecret, reportOffCharacter }

Future<MessageAction?> showMessageActions(
  BuildContext context, {
  required bool isPinned,
}) {
  return showModalBottomSheet<MessageAction>(
    context: context,
    showDragHandle: true,
    builder: (context) => SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(
            leading: const Icon(Icons.push_pin_outlined),
            title: Text(isPinned ? 'Zaten sabitlendi' : 'Bunu unutma'),
            subtitle: const Text('Hikâye Defteri\'ne eklenir, karakter hatırlar'),
            enabled: !isPinned,
            onTap: () => Navigator.pop(context, MessageAction.pin),
          ),
          const Divider(height: 1),
          ListTile(
            leading: const Icon(Icons.psychology_alt_outlined),
            title: const Text('Bunu bilmemeliydi'),
            subtitle: const Text('Karakter öğrenmediği bir şeyi biliyor'),
            onTap: () => Navigator.pop(context, MessageAction.reportKnewSecret),
          ),
          ListTile(
            leading: const Icon(Icons.history_toggle_off),
            title: const Text('Yanlış hatırlıyor'),
            subtitle: const Text('Olanları farklı anlatıyor'),
            onTap: () => Navigator.pop(context, MessageAction.reportWrongMemory),
          ),
          ListTile(
            leading: const Icon(Icons.theater_comedy_outlined),
            title: const Text('Karakterine uymuyor'),
            subtitle: const Text('Böyle konuşmazdı'),
            onTap: () => Navigator.pop(context, MessageAction.reportOffCharacter),
          ),
        ],
      ),
    ),
  );
}

extension MessageActionWire on MessageAction {
  /// canon_reports.reason ile aynı değerler.
  String? get reportReason => switch (this) {
        MessageAction.reportKnewSecret => 'knew_secret',
        MessageAction.reportWrongMemory => 'wrong_memory',
        MessageAction.reportOffCharacter => 'character_off',
        MessageAction.pin => null,
      };
}
