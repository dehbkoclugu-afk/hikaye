/// Kristal paketleri.
///
/// Ürün kimlikleri sunucudaki RevenueCat eşlemesiyle (CRYSTAL_PRODUCTS) AYNI
/// olmalı; fiyat mağazadan gelir, buraya yazılmaz.
///
/// Not: kristal yalnızca PAHALI EKSTRALAR içindir — bonus bölüm, sesli mesaj,
/// sahne görseli. Hikâyenin kendisi kristalsiz de devam eder ve hiçbir seçenek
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
