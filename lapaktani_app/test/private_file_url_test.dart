import 'package:flutter_test/flutter_test.dart';
import 'package:lapaktani_app/core/services/private_file_url.dart';

void main() {
  const base = 'https://api-lapaktani.velosixraptor.my.id/api';
  const origin = 'https://api-lapaktani.velosixraptor.my.id';

  group('resolvePrivateFileUrl', () {
    test('relative proxy path resolves against the API origin', () {
      expect(
        resolvePrivateFileUrl('/api/files/private/ktp/a.jpg', base),
        '$origin/api/files/private/ktp/a.jpg',
      );
    });

    test('absolute proxy URL from another host is re-based to the API origin', () {
      expect(
        resolvePrivateFileUrl(
            'http://10.0.2.2:3000/api/files/private/store_sk/sk.pdf', base),
        '$origin/api/files/private/store_sk/sk.pdf',
      );
    });

    test('legacy public KTP / docs / kyc paths map to the private proxy', () {
      expect(resolvePrivateFileUrl('uploads/ktp/k.jpg', base),
          '$origin/api/files/private/ktp/k.jpg');
      expect(resolvePrivateFileUrl('/uploads/docs/sk.pdf', base),
          '$origin/api/files/private/store_sk/sk.pdf');
      expect(resolvePrivateFileUrl('http://h/uploads/kyc/x.jpg?v=1', base),
          '$origin/api/files/private/store_sk/x.jpg');
    });

    test('public media and empty values are not private', () {
      expect(
          resolvePrivateFileUrl('https://h/uploads/products/tomat.jpg', base),
          isNull);
      expect(resolvePrivateFileUrl('', base), isNull);
      expect(resolvePrivateFileUrl(null, base), isNull);
      expect(isPrivateFileUrl('https://lh3.googleusercontent.com/a', base),
          isFalse);
    });

    test('apiOriginFromBaseUrl strips the /api suffix and trailing slashes', () {
      expect(apiOriginFromBaseUrl('http://localhost:3000/api/'),
          'http://localhost:3000');
      expect(apiOriginFromBaseUrl('http://localhost:3000'),
          'http://localhost:3000');
    });
  });
}
