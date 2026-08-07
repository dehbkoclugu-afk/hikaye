import 'dart:io';

import 'package:purchases_flutter/purchases_flutter.dart';

/// RevenueCat istemcisi tek noktada tutulur. Erişim kararı yine sunucudadır;
/// SDK yalnız mağaza ürünlerini gösterir, satın alır ve restore eder.
class PurchaseService {
  PurchaseService._();

  static final instance = PurchaseService._();

  bool _configured = false;

  bool get isAvailable => _configured;

  Future<void> configure({required String apiKey, String? appUserId}) async {
    if (apiKey.isEmpty || !(Platform.isIOS || Platform.isAndroid)) return;

    try {
      final alreadyConfigured = await Purchases.isConfigured;
      if (!alreadyConfigured) {
        final configuration = PurchasesConfiguration(apiKey)..appUserID = appUserId;
        await Purchases.configure(configuration);
      } else if (appUserId != null) {
        await Purchases.logIn(appUserId);
      }
      _configured = true;
    } catch (_) {
      // Mağaza yapılandırması uygulamanın hikâye akışını bloke etmemeli.
      _configured = false;
    }
  }

  Future<void> identify(String userId) async {
    if (!_configured) return;
    try {
      if (await Purchases.appUserID == userId) return;
      await Purchases.logIn(userId);
    } catch (_) {
      // Supabase oturum açma başarısını mağaza kimliklendirmesine bağlamayız.
    }
  }

  Future<void> resetIdentity() async {
    if (!_configured) return;
    try {
      if (await Purchases.isAnonymous) return;
      await Purchases.logOut();
    } catch (_) {
      // Çıkış/hesap silme RevenueCat erişilebilir olmasa da tamamlanmalıdır.
    }
  }

  Future<Offering?> currentOffering() async {
    if (!_configured) return null;
    return (await Purchases.getOfferings()).current;
  }

  Future<CustomerInfo> purchasePackage(Package package) {
    return Purchases.purchasePackage(package);
  }

  Future<List<StoreProduct>> crystalProducts(Iterable<String> productIds) async {
    if (!_configured) return const [];
    return Purchases.getProducts(
      productIds.toList(growable: false),
      productCategory: ProductCategory.nonSubscription,
    );
  }

  Future<CustomerInfo> purchaseProduct(StoreProduct product) {
    return Purchases.purchaseStoreProduct(product);
  }

  Future<CustomerInfo> restore() => Purchases.restorePurchases();
}
