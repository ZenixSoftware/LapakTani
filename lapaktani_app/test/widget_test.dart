import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:lapaktani_app/core/services/api_service.dart';
import 'package:lapaktani_app/core/theme/app_colors.dart';
import 'package:lapaktani_app/core/widgets/lapaktani_ui.dart';
import 'package:lapaktani_app/features/auth/auth_repository.dart';
import 'package:lapaktani_app/features/navigation/role_based_app_shell.dart';
import 'package:lapaktani_app/main.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets('LapakTani app initialization smoke test',
      (WidgetTester tester) async {
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(const LapakTaniApp());
    expect(find.byType(RoleBasedAppShell), findsOneWidget);
  });

  test('User.fromJson & refreshCurrentUser handle B2B flags and unauthenticated startup safely',
      () async {
    TestWidgetsFlutterBinding.ensureInitialized();
    SharedPreferences.setMockInitialValues({});
    final retailUser = User.fromJson({
      'id': 'u-1',
      'email': 'seller@lapaktani.id',
      'role': 'admin',
      'admin_tier': 'RETAIL_MERCHANT',
      'is_b2b_verified': 0,
    });
    expect(retailUser.isB2bVerified, isFalse);

    final b2bUser = User.fromJson({
      'id': 'u-1',
      'email': 'seller@lapaktani.id',
      'role': 'admin',
      'admin_tier': 'B2B_OFFTAKER',
      'is_b2b_verified': 1,
    });
    expect(b2bUser.isB2bVerified, isTrue);
    expect(b2bUser.adminTier, 'B2B_OFFTAKER');

    // Should return null gracefully when no token is present without throwing
    final refreshed = await ApiService().refreshCurrentUser();
    expect(refreshed, isNull);
  });

  testWidgets('Shared LapakTani UI primitives render without overflow at 360dp width',
      (WidgetTester tester) async {
    await tester.binding.setSurfaceSize(const Size(360, 760));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          appBar: const LapakTaniAppBar(
            title: 'Etalase Mitra Tani Sangat Panjang Untuk Uji Layar Kecil',
            subtitle: 'Penjual B2B Terverifikasi • Desa Dungkek',
          ),
          body: ListView(
            padding: const EdgeInsets.all(16),
            children: const [
              LapakTaniCard(
                child: Row(
                  children: [
                    Expanded(child: Text('Katalog & Harga')),
                    SizedBox(width: 8),
                    LapakTaniStatusPill(
                      label: 'Penjual B2B Terverifikasi',
                      backgroundColor: AppColors.primaryTint,
                      textColor: AppColors.primaryDark,
                    ),
                  ],
                ),
              ),
              SizedBox(height: 12),
              LapakTaniEmptyState(
                icon: Icons.storefront,
                title: 'Belum Ada Produk',
                subtitle: 'Tambahkan produk untuk mulai berjualan.',
              ),
            ],
          ),
        ),
      ),
    );

    expect(tester.takeException(), isNull);
    expect(find.byType(LapakTaniAppBar), findsOneWidget);
    expect(find.byType(LapakTaniCard), findsOneWidget);
    expect(find.byType(LapakTaniStatusPill), findsOneWidget);
    expect(find.byType(LapakTaniEmptyState), findsOneWidget);
  });
}
