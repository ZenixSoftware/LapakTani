/// URL helpers for private identity documents (e-KTP, selfie+KTP, store SK).
///
/// These files are only served by the authenticated backend proxy
/// `GET /api/files/private/:category/:filename` (Authorization + X-API-Key).
/// Legacy public paths (`uploads/ktp|docs|kyc/...`) map onto the same proxy.
library;

const String privateFileSegment = '/api/files/private/';

final RegExp _legacyPrivatePath =
    RegExp(r'(?:^|/)uploads/(ktp|docs|kyc)/([^/?#]+)$', caseSensitive: false);

const Map<String, String> _legacyCategory = {
  'ktp': 'ktp',
  'docs': 'store_sk',
  'kyc': 'store_sk',
};

/// `https://host/api` -> `https://host`
String apiOriginFromBaseUrl(String baseUrl) {
  var origin = baseUrl.trim();
  while (origin.endsWith('/')) {
    origin = origin.substring(0, origin.length - 1);
  }
  if (origin.endsWith('/api')) {
    origin = origin.substring(0, origin.length - 4);
  }
  return origin;
}

/// Absolute proxy URL for a private document, or `null` if [url] is not private.
String? resolvePrivateFileUrl(String? url, String baseUrl) {
  if (url == null || url.trim().isEmpty) return null;
  final trimmed = url.trim();
  final origin = apiOriginFromBaseUrl(baseUrl);

  final idx = trimmed.indexOf(privateFileSegment);
  if (idx != -1) return '$origin${trimmed.substring(idx)}';

  final match = _legacyPrivatePath.firstMatch(trimmed.split('?').first);
  if (match != null) {
    final category = _legacyCategory[match.group(1)!.toLowerCase()]!;
    return '$origin$privateFileSegment$category/${match.group(2)}';
  }
  return null;
}

bool isPrivateFileUrl(String? url, String baseUrl) =>
    resolvePrivateFileUrl(url, baseUrl) != null;
