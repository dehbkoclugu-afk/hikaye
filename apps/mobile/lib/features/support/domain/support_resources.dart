/// Kriz destek hatları.
///
/// UYARI — bakım gerektirir:
/// Bu liste ülkeye göre değişir ve YANLIŞ NUMARA GÖSTERMEK zararlıdır.
/// Uygulama İspanyolca, Portekizce ve Arapça pazarlara açıldığında burası
/// uzaktan yapılandırmadan (feature_flags / remote config) beslenmeli;
/// yeni bir pazar açılırken numaralar yerel olarak DOĞRULANMADAN eklenmemeli.
///
/// Bilinmeyen bir bölge için uydurma numara göstermek yerine, genel acil
/// servis yönlendirmesi yapılır — eksik bilgi, yanlış bilgiden iyidir.
class SupportResources {
  const SupportResources({required this.lines, required this.regionNote});

  final List<SupportLine> lines;
  final String regionNote;

  static SupportResources forLocale(String languageCode) {
    return switch (languageCode) {
      'tr' => const SupportResources(
          lines: [
            SupportLine(
              name: 'Acil Çağrı Merkezi',
              number: '112',
              description: 'Sağlık, polis, itfaiye — hayati tehlike durumunda',
            ),
            SupportLine(
              name: 'Sosyal Destek Hattı',
              number: '183',
              description: 'Aile ve Sosyal Hizmetler Bakanlığı, 7/24 ücretsiz',
            ),
          ],
          regionNote: 'Numaralar Türkiye içindir.',
        ),
      _ => const SupportResources(
          lines: [],
          regionNote:
              'Bulunduğun ülkenin acil servis numarasını ara. Uluslararası kriz '
              'hatlarına findahelpline.com üzerinden ulaşabilirsin.',
        ),
    };
  }
}

class SupportLine {
  const SupportLine({
    required this.name,
    required this.number,
    required this.description,
  });

  final String name;
  final String number;
  final String description;
}
