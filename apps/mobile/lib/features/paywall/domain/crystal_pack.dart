/// Kristal paketleri.
///
/// Ürün kimlikleri sunucudaki RevenueCat eşlemesiyle (CRYSTAL_PRODUCTS) AYNI
/// olmalı; fiyat mağazadan gelir, buraya yazılmaz.
///
/// Not: kristal yalnızca isteğe bağlı ekstra bölüm gibi PAHALI EKSTRALAR
/// içindir. Ana hikâye akışı kristalsiz de devam eder ve hiçbir diyalog seçimi
/// kristal arkasında kilitli değildir.
class CrystalPack {
  const CrystalPack({
    required this.productId,
    required this.crystals,
    this.bonusLabel,
    this.isBestValue = false,
  });

  final String productId;
  final int crystals;
  final String? bonusLabel;
  final bool isBestValue;

  static const packs = [
    CrystalPack(productId: 'crystals_100', crystals: 100),
    CrystalPack(productId: 'crystals_300', crystals: 330, bonusLabel: '+30 hediye'),
    CrystalPack(
      productId: 'crystals_1000',
      crystals: 1200,
      bonusLabel: '+200 hediye',
      isBestValue: true,
    ),
  ];
}
