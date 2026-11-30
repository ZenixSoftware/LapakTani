import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:http_parser/http_parser.dart';
import 'package:mime/mime.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../features/auth/auth_repository.dart';
import '../config/app_config.dart';
import 'user_session.dart';

class ApiService {
  static final ApiService _instance = ApiService._internal();
  factory ApiService() => _instance;
  ApiService._internal();

  static String get baseUrl => AppConfig.baseUrl;
  static const String tokenKey = 'jwt_token';
  static const String userKey = 'auth_user';

  static const FlutterSecureStorage _secureStorage = FlutterSecureStorage(
    aOptions: AndroidOptions(
      encryptedSharedPreferences: true,
    ),
    iOptions: IOSOptions(
      accessibility: KeychainAccessibility.first_unlock,
    ),
  );

  final http.Client _client = http.Client();

  /// Plaintext SharedPreferences keys used by older builds to store the JWT.
  static const List<String> _legacyTokenKeys = [
    tokenKey,
    'lapaktani_token',
    'token',
    'auth_token',
  ];

  Future<void> _removeLegacyPlaintextTokens(SharedPreferences prefs) async {
    for (final key in _legacyTokenKeys) {
      await prefs.remove(key);
    }
  }

  /// Reads the JWT from secure storage (Keychain / EncryptedSharedPreferences).
  /// Tokens left in plaintext SharedPreferences by older builds are moved into
  /// secure storage once and then deleted. Plaintext is only used as a last
  /// resort when secure storage is unavailable on this platform.
  Future<String?> getToken() async {
    bool secureStorageAvailable = true;
    try {
      final secureToken = await _secureStorage.read(key: tokenKey);
      if (secureToken != null && secureToken.isNotEmpty) {
        return secureToken;
      }
    } catch (_) {
      secureStorageAvailable = false;
    }

    try {
      final prefs = await SharedPreferences.getInstance();
      String? legacyToken;
      for (final key in _legacyTokenKeys) {
        final value = prefs.getString(key);
        if (value != null && value.isNotEmpty) {
          legacyToken = value;
          break;
        }
      }

      if (legacyToken != null && secureStorageAvailable) {
        try {
          await _secureStorage.write(key: tokenKey, value: legacyToken);
          await _removeLegacyPlaintextTokens(prefs);
        } catch (_) {}
      }
      return legacyToken;
    } catch (_) {}

    return null;
  }

  Future<void> saveToken(String token) async {
    try {
      await _secureStorage.write(key: tokenKey, value: token);
      final prefs = await SharedPreferences.getInstance();
      await _removeLegacyPlaintextTokens(prefs);
      return;
    } catch (e) {
      debugPrint('[ApiService] Secure storage unavailable, using fallback: $e');
    }

    // Fallback only when secure storage fails on this platform.
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(tokenKey, token);
    } catch (_) {}
  }

  Future<void> saveUser(Map<String, dynamic> user) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(userKey, jsonEncode(user));
  }

  Future<Map<String, dynamic>?> getUser() async {
    final prefs = await SharedPreferences.getInstance();
    final userStr = prefs.getString(userKey) ?? prefs.getString('user');
    if (userStr == null) return null;
    try {
      return jsonDecode(userStr) as Map<String, dynamic>;
    } catch (_) {
      return null;
    }
  }

  Future<void> clearAuth() async {
    try {
      await _secureStorage.deleteAll();
    } catch (_) {}

    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(tokenKey);
      await prefs.remove('lapaktani_token');
      await prefs.remove('token');
      await prefs.remove('auth_token');
      await prefs.remove(userKey);
      await prefs.remove('user');
    } catch (_) {}
  }

  /// Sync current user profile, role tier & B2B verification status from GET /auth/me.
  /// Handles 401 and network errors gracefully without throwing on startup.
  Future<User?> refreshCurrentUser() async {
    try {
      final existingToken = await getToken();
      if (existingToken == null || existingToken.trim().isEmpty) {
        return null;
      }

      final response = await _fetchGet('/auth/me');
      if (response.statusCode == 401 ||
          response.statusCode < 200 ||
          response.statusCode >= 300 ||
          response.body.isEmpty) {
        return null;
      }

      final dynamic decoded = jsonDecode(response.body);
      if (decoded is! Map<String, dynamic>) {
        return null;
      }

      final freshToken = decoded['token']?.toString();
      if (freshToken != null && freshToken.trim().isNotEmpty) {
        await saveToken(freshToken.trim());
      }

      final rawUser = decoded['user'] ?? decoded['data'];
      if (rawUser is! Map) {
        return null;
      }

      final userMap = Map<String, dynamic>.from(rawUser);
      await saveUser(userMap);
      final user = User.fromJson(userMap);
      AuthRepository.setCurrentUser(user);
      UserSession().setUser(user);
      return user;
    } catch (_) {
      return null;
    }
  }

  Future<Map<String, String>> _buildHeaders({
    Map<String, String>? extraHeaders,
  }) async {
    await AppConfig.ensureLoaded();
    final headers = <String, String>{
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'X-API-Key': AppConfig.apiKey,
    };
    final token = await getToken();
    if (token != null && token.trim().isNotEmpty) {
      headers['Authorization'] = 'Bearer ${token.trim()}';
    }
    if (extraHeaders != null) {
      headers.addAll(extraHeaders);
    }
    return headers;
  }

  static Future<http.Response> get(String path) => _instance._fetchGet(path);

  Future<List<dynamic>> getProducts({String? query}) async {
    try {
      final String path = (query != null && query.trim().isNotEmpty)
          ? '/products?search=${Uri.encodeComponent(query.trim())}'
          : '/products';
      final response = await _fetchGet(path);
      if (response.statusCode == 200) {
        final Map<String, dynamic> body =
            jsonDecode(response.body) as Map<String, dynamic>;
        final List<dynamic> list = (body['data'] as List<dynamic>?) ?? [];
        if (query != null && query.trim().isNotEmpty) {
          final q = query.trim().toLowerCase();
          return list.where((item) {
            if (item is! Map) return false;
            final title = (item['title'] ?? '').toString().toLowerCase();
            final category = (item['category'] ?? '').toString().toLowerCase();
            final grade = (item['grade'] ?? '').toString().toLowerCase();
            final poktan = (item['poktan_name'] ?? '').toString().toLowerCase();
            final village = (item['village_name'] ?? '').toString().toLowerCase();
            return title.contains(q) ||
                category.contains(q) ||
                grade.contains(q) ||
                poktan.contains(q) ||
                village.contains(q);
          }).toList();
        }
        return list;
      }
      return [];
    } catch (_) {
      return [];
    }
  }

  Future<List<Map<String, dynamic>>> getCartItems() async {
    try {
      final response = await _fetchGet('/cart');
      if (response.statusCode == 200) {
        final Map<String, dynamic> body =
            jsonDecode(response.body) as Map<String, dynamic>;
        final List<dynamic> list = (body['data'] as List<dynamic>?) ??
            (body['items'] as List<dynamic>?) ??
            (body['cart'] as List<dynamic>?) ??
            [];
        return list.map((e) => Map<String, dynamic>.from(e as Map)).toList();
      }
      return [];
    } catch (_) {
      return [];
    }
  }

  Future<bool> addToCart({
    required String productId,
    int quantity = 1,
    String? gradeId,
  }) async {
    final token = await getToken();
    if (token == null || token.isEmpty) {
      throw const SocketException('UNAUTHENTICATED');
    }
    try {
      final response = await _post('/cart', {
        'product_id': productId,
        'quantity': quantity,
        'grade_id': ?gradeId,
      });
      if (response.statusCode == 401) {
        throw const SocketException('UNAUTHENTICATED');
      }
      return response.statusCode >= 200 && response.statusCode < 300;
    } on SocketException catch (e) {
      if (e.message == 'UNAUTHENTICATED') rethrow;
      return false;
    } catch (_) {
      return false;
    }
  }

  Future<bool> updateCartQty({
    required String cartItemId,
    required int quantity,
  }) async {
    try {
      final response = await _put('/cart/$cartItemId', {
        'quantity': quantity,
      });
      return response.statusCode >= 200 && response.statusCode < 300;
    } catch (_) {
      return false;
    }
  }

  Future<bool> removeCartItem(String cartItemId) async {
    try {
      final response = await _delete('/cart/$cartItemId');
      return response.statusCode >= 200 && response.statusCode < 300;
    } catch (_) {
      return false;
    }
  }

  Future<bool> clearCart() async {
    try {
      final response = await _delete('/cart');
      return response.statusCode >= 200 && response.statusCode < 300;
    } catch (_) {
      return false;
    }
  }

  Future<Map<String, dynamic>?> createCheckoutOrder({
    required List<Map<String, dynamic>> items,
    required String deliveryAddress,
    required int shippingFee,
    required String courierService,
    String paymentMethod = 'LAPAKPAY_SIMULATOR',
    bool? wholesaleAgreementAccepted,
    String? wholesaleAgreementNote,
  }) async {
    final response = await _post('/orders/checkout', {
      'items': items,
      'delivery_address': deliveryAddress,
      'shipping_fee': shippingFee,
      'courier_service': courierService,
      'payment_method': paymentMethod,
      'wholesale_agreement_accepted': ?wholesaleAgreementAccepted,
      if (wholesaleAgreementNote != null &&
          wholesaleAgreementNote.trim().isNotEmpty)
        'wholesale_agreement_note': wholesaleAgreementNote.trim(),
    });

    final decoded = jsonDecode(response.body);
    if (response.statusCode >= 200 && response.statusCode < 300) {
      if (decoded['success'] == true) {
        return decoded['data'] as Map<String, dynamic>?;
      }
    } else {
      throw Exception(decoded['message'] ?? 'Gagal memproses pesanan (${response.statusCode})');
    }
    return null;
  }

  Future<List<Map<String, dynamic>>> getMyOrders() async {
    try {
      final response = await _fetchGet('/orders/my-orders');
      if (response.statusCode >= 200 && response.statusCode < 300) {
        final decoded = jsonDecode(response.body);
        if (decoded['success'] == true && decoded['data'] is List) {
          return List<Map<String, dynamic>>.from(decoded['data']);
        }
      }
      return [];
    } catch (_) {
      return [];
    }
  }

  Future<List<Map<String, dynamic>>> getFarmerOrders() async {
    try {
      final response = await _fetchGet('/orders/farmer/orders');
      if (response.statusCode >= 200 && response.statusCode < 300) {
        final decoded = jsonDecode(response.body);
        if (decoded['success'] == true && decoded['data'] is List) {
          return List<Map<String, dynamic>>.from(decoded['data']);
        }
      }
      return [];
    } catch (_) {
      return [];
    }
  }

  Future<Map<String, dynamic>?> updateOrderStatus(String orderId, String newStatus) async {
    try {
      final response = await _put('/orders/$orderId/status', {
        'status': newStatus,
        'order_status': newStatus,
      });
      if (response.statusCode >= 200 && response.statusCode < 300) {
        final decoded = jsonDecode(response.body);
        if (decoded is Map<String, dynamic>) {
          final result = Map<String, dynamic>.from(decoded);
          if (decoded['data'] is Map) {
            result.addAll(Map<String, dynamic>.from(decoded['data']));
          }
          result['status'] ??= newStatus;
          return result;
        }
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  Future<Map<String, dynamic>?> getSoilTelemetry(String productId) async {
    try {
      final response = await _fetchGet('/soil/telemetry/$productId');
      if (response.statusCode >= 200 && response.statusCode < 300) {
        final decoded = jsonDecode(response.body);
        if (decoded['success'] == true && decoded['data'] is Map) {
          return Map<String, dynamic>.from(decoded['data']);
        }
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  Future<Map<String, dynamic>?> getOrderDetails(String orderId) async {
    try {
      final response = await _fetchGet('/orders/$orderId');
      if (response.statusCode >= 200 && response.statusCode < 300) {
        final decoded = jsonDecode(response.body);
        if (decoded['success'] == true && decoded['data'] is Map) {
          return Map<String, dynamic>.from(decoded['data']);
        }
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  Future<Map<String, dynamic>?> chargeMidtrans({
    required String orderId,
    required double amount,
    required String paymentType,
    String? bank,
  }) async {
    try {
      final payload = {
        'order_id': orderId,
        'gross_amount': amount,
        'payment_type': paymentType,
        'bank': ?bank,
      };
      final response = await _post('/payments/charge', payload);
      if (response.statusCode >= 200 && response.statusCode < 300) {
        final decoded = jsonDecode(response.body);
        if (decoded['success'] == true && decoded['data'] is Map) {
          return Map<String, dynamic>.from(decoded['data']);
        }
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  /// Fetch active open forward harvest pools (Bursa Partai B2B)
  Future<List<Map<String, dynamic>>> getB2BHarvestPools() async {
    try {
      final response = await _fetchGet('/b2b-contracts/pools');
      if (response.statusCode == 200) {
        final Map<String, dynamic> body = jsonDecode(response.body);
        final List<dynamic> list = (body['data'] as List<dynamic>?) ?? [];
        return list.map((e) => Map<String, dynamic>.from(e as Map)).toList();
      }
    } catch (e) {
      debugPrint('[API_SERVICE] Error fetching B2B harvest pools: $e');
    }
    return [];
  }

  /// Buyer takes wholesale quota from open harvest pool
  Future<bool> takeB2BQuota({
    required String poolId,
    required double quantityKg,
    String? buyerName,
  }) async {
    try {
      final Map<String, dynamic> payload = {
        'pool_id': poolId,
        'quantity_kg': quantityKg,
      };
      if (buyerName != null) {
        payload['buyer_name'] = buyerName;
      }
      final response = await _post('/b2b-contracts/take-quota', payload);
      return response.statusCode == 200 || response.statusCode == 201;
    } catch (e) {
      debugPrint('[API_SERVICE] Error taking B2B quota: $e');
      return false;
    }
  }

  /// Mitra Tani creates a new forward harvest pool
  Future<bool> createB2BHarvestPool({
    required String commodityName,
    required double totalQuotaKg,
    required double pricePerKg,
    required String targetHarvestDate,
    String? variety,
    String? grade,
    double? minOrderKg,
    String? packagingSop,
    bool? autoSpillover,
    String? imageUrl,
    String? notes,
    String? mitraName,
  }) async {
    try {
      final Map<String, dynamic> payload = {
        'commodity_name': commodityName,
        'total_quota_kg': totalQuotaKg,
        'price_per_kg': pricePerKg,
        'target_harvest_date': targetHarvestDate,
      };
      if (variety != null) payload['variety'] = variety;
      if (grade != null) payload['grade'] = grade;
      if (minOrderKg != null) payload['min_order_kg'] = minOrderKg;
      if (packagingSop != null) payload['packaging_sop'] = packagingSop;
      if (autoSpillover != null) payload['auto_spillover'] = autoSpillover ? 1 : 0;
      if (imageUrl != null) payload['image_url'] = imageUrl;
      if (notes != null) payload['notes'] = notes;
      if (mitraName != null) payload['mitra_name'] = mitraName;

      final response = await _post('/b2b-contracts/pools', payload);
      return response.statusCode == 200 || response.statusCode == 201;
    } catch (e) {
      debugPrint('[API_SERVICE] Error creating B2B pool: $e');
      return false;
    }
  }

  /// Zero-Waste Spillover: spill unsold B2B quota into retail inventory
  Future<Map<String, dynamic>?> spilloverToRetail({required String poolId}) async {
    try {
      final response = await _post('/b2b-contracts/pools/$poolId/spillover-to-retail', {});
      if (response.statusCode == 200) {
        return jsonDecode(response.body) as Map<String, dynamic>;
      }
    } catch (e) {
      debugPrint('[API_SERVICE] Error spilling over to retail: $e');
    }
    return null;
  }

  /// US-25 Alias: Spot Market / Surplus Panen Penyaluran
  Future<Map<String, dynamic>?> spotSurplusSpillover({required String poolId}) =>
      spilloverToRetail(poolId: poolId);

  /// US-27: Get spatial soil fertility map for PPL
  Future<List<Map<String, dynamic>>> getSpatialSoilMap() async {
    try {
      final response = await _fetchGet('/penyuluh/soil-map');
      if (response.statusCode == 200) {
        final data = jsonDecode(response.body);
        if (data['data'] is List) {
          return List<Map<String, dynamic>>.from(data['data']);
        }
      }
    } catch (e) {
      debugPrint('[API_SERVICE] Error fetching spatial soil map: $e');
    }
    return [];
  }

  Future<Map<String, dynamic>?> checkPaymentStatus(String orderId) async {
    try {
      final response = await _fetchGet('/payments/status/$orderId');
      if (response.statusCode >= 200 && response.statusCode < 300) {
        final decoded = jsonDecode(response.body);
        if (decoded['success'] == true && decoded['data'] is Map) {
          return Map<String, dynamic>.from(decoded['data']);
        }
      }
      return await getOrderPaymentStatus(orderId);
    } catch (_) {
      return await getOrderPaymentStatus(orderId);
    }
  }

  Future<Map<String, dynamic>?> getOrderPaymentStatus(String orderId) async {
    try {
      final response = await _fetchGet('/orders/$orderId/payment');
      if (response.statusCode >= 200 && response.statusCode < 300) {
        final decoded = jsonDecode(response.body);
        if (decoded['success'] == true && decoded['data'] is Map) {
          return Map<String, dynamic>.from(decoded['data']);
        }
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  Future<bool> simulatePaymentWebhook(String orderId, {String status = 'settlement'}) async {
    try {
      final response = await _post('/orders/$orderId/simulate-payment', {
        'status': status,
      });
      if (response.statusCode >= 200 && response.statusCode < 300) {
        final decoded = jsonDecode(response.body);
        return decoded['success'] == true;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  // --- US-19: Pest Alert & Reporting Methods ---
  Future<Map<String, dynamic>?> getActivePestAlert({String? poktanName}) async {
    try {
      final q = poktanName != null ? '?farmer_group_name=${Uri.encodeComponent(poktanName)}' : '';
      final response = await _fetchGet('/pest-reports/active-alert$q');
      if (response.statusCode == 200) {
        return jsonDecode(response.body) as Map<String, dynamic>;
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  Future<Map<String, dynamic>?> createPestReport(Map<String, dynamic> payload) async {
    try {
      final response = await _post('/pest-reports', payload);
      if (response.statusCode == 200 || response.statusCode == 201) {
        return jsonDecode(response.body) as Map<String, dynamic>;
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  Future<http.Response> _fetchGet(String path) async {
    final normalizedPath = path.startsWith('/') ? path : '/$path';
    final url = Uri.parse('$baseUrl$normalizedPath');
    try {
      final headers = await _buildHeaders();
      final response = await _client.get(url, headers: headers).timeout(
            const Duration(seconds: 15),
          );
      return response;
    } on SocketException {
      throw const SocketException(
        'Tidak dapat terhubung ke server backend lokal (http://10.0.2.2:3000). Pastikan server Express aktif.',
      );
    } catch (e) {
      rethrow;
    }
  }

  static Future<http.Response> post(String path, Map<String, dynamic> body) =>
      _instance._post(path, body);

  Future<http.Response> _post(String path, Map<String, dynamic> body) async {
    final normalizedPath = path.startsWith('/') ? path : '/$path';
    final url = Uri.parse('$baseUrl$normalizedPath');
    try {
      final headers = await _buildHeaders();
      final response = await _client
          .post(
            url,
            headers: headers,
            body: jsonEncode(body),
          )
          .timeout(
            const Duration(seconds: 15),
          );
      return response;
    } on SocketException {
      throw const SocketException(
        'Tidak dapat terhubung ke server backend lokal (http://10.0.2.2:3000). Pastikan server Express aktif.',
      );
    } catch (e) {
      rethrow;
    }
  }

  static Future<http.Response> put(String path, Map<String, dynamic> body) =>
      _instance._put(path, body);

  Future<http.Response> _put(String path, Map<String, dynamic> body) async {
    final normalizedPath = path.startsWith('/') ? path : '/$path';
    final url = Uri.parse('$baseUrl$normalizedPath');
    try {
      final headers = await _buildHeaders();
      final response = await _client
          .put(
            url,
            headers: headers,
            body: jsonEncode(body),
          )
          .timeout(
            const Duration(seconds: 15),
          );
      return response;
    } on SocketException {
      throw const SocketException(
        'Tidak dapat terhubung ke server backend lokal (http://10.0.2.2:3000). Pastikan server Express aktif.',
      );
    } catch (e) {
      rethrow;
    }
  }

  static Future<http.Response> delete(String path) => _instance._delete(path);

  Future<http.Response> _delete(String path) async {
    final normalizedPath = path.startsWith('/') ? path : '/$path';
    final url = Uri.parse('$baseUrl$normalizedPath');
    try {
      final headers = await _buildHeaders();
      final response = await _client.delete(url, headers: headers).timeout(
            const Duration(seconds: 15),
          );
      return response;
    } on SocketException {
      throw const SocketException(
        'Tidak dapat terhubung ke server backend lokal (http://10.0.2.2:3000). Pastikan server Express aktif.',
      );
    } catch (e) {
      rethrow;
    }
  }

  static Future<Map<String, dynamic>> uploadImage(
    String endpoint,
    File imageFile, {
    String fieldName = 'image',
  }) =>
      _instance._uploadImage(endpoint, imageFile, fieldName: fieldName);

  Future<Map<String, dynamic>> _uploadImage(
    String endpoint,
    File imageFile, {
    String fieldName = 'image',
  }) async {
    final normalizedPath = endpoint.startsWith('/') ? endpoint : '/$endpoint';
    final url = Uri.parse('$baseUrl$normalizedPath');

    try {
      await AppConfig.ensureLoaded();
      final request = http.MultipartRequest('POST', url);
      final token = await getToken();
      if (token != null && token.trim().isNotEmpty) {
        request.headers['Authorization'] = 'Bearer ${token.trim()}';
      }
      request.headers['Accept'] = 'application/json';
      request.headers['X-API-Key'] = AppConfig.apiKey;

      final mimeType = lookupMimeType(imageFile.path) ?? 'image/jpeg';
      final mimeSplit = mimeType.split('/');
      final mediaType = MediaType(mimeSplit[0], mimeSplit[1]);

      final multipartFile = await http.MultipartFile.fromPath(
        fieldName,
        imageFile.path,
        contentType: mediaType,
      );
      request.files.add(multipartFile);

      final streamedResponse = await request.send().timeout(
            const Duration(seconds: 30),
          );
      final response = await http.Response.fromStream(streamedResponse);
      final dynamic decoded = jsonDecode(response.body);

      if (response.statusCode >= 200 && response.statusCode < 300) {
        if (decoded is Map<String, dynamic>) {
          return decoded;
        }
        return {'success': true, 'data': decoded};
      } else {
        final errorMsg = decoded is Map && decoded['message'] != null
            ? decoded['message'].toString()
            : 'Gagal mengunggah gambar (${response.statusCode})';
        throw Exception(errorMsg);
      }
    } on SocketException {
      throw const SocketException(
        'Tidak dapat terhubung ke server backend lokal (http://10.0.2.2:3000). Pastikan server Express aktif.',
      );
    } catch (e) {
      rethrow;
    }
  }

  /// Ambil daftar titik monitoring lahan Sumenep & telemetri 8-in-1
  Future<List<Map<String, dynamic>>> getMonitoringLahan({
    String kategori = 'all',
    String komoditas = '',
  }) async {
    final queryParams = <String>[];
    if (kategori != 'all' && kategori.isNotEmpty) {
      queryParams.add('kategori=${Uri.encodeQueryComponent(kategori)}');
    }
    if (komoditas.trim().isNotEmpty) {
      queryParams.add('komoditas=${Uri.encodeQueryComponent(komoditas.trim())}');
    }
    final qs = queryParams.isEmpty ? '' : '?${queryParams.join('&')}';

    final response = await _fetchGet('/soil/monitoring-lahan$qs');
    if (response.statusCode >= 200 && response.statusCode < 300) {
      final decoded = jsonDecode(response.body);
      if (decoded is Map<String, dynamic> && decoded['data'] is List) {
        return List<Map<String, dynamic>>.from(decoded['data'] as List);
      }
    }
    return <Map<String, dynamic>>[];
  }

  /// Ambil statistik ringkasan & titik kritis Sumenep dari Model_Monitoring_Lahan
  Future<Map<String, dynamic>> getMonitoringSummary() async {
    final response = await _fetchGet('/soil/monitoring-summary');
    if (response.statusCode >= 200 && response.statusCode < 300) {
      final decoded = jsonDecode(response.body);
      if (decoded is Map<String, dynamic> && decoded['data'] is Map) {
        return Map<String, dynamic>.from(decoded['data'] as Map);
      }
    }
    return <String, dynamic>{};
  }

  /// Simpan data monitoring lahan + telemetri 8-in-1 (+ opsional 3 foto lapangan)
  Future<Map<String, dynamic>> saveMonitoringLahan(
    Map<String, dynamic> payload, {
    Map<String, String>? filePaths,
  }) async {
    final validFiles = <String, File>{};
    if (filePaths != null) {
      filePaths.forEach((field, path) {
        if (path.trim().isNotEmpty) {
          final file = File(path.trim());
          if (file.existsSync()) {
            validFiles[field] = file;
          }
        }
      });
    }

    if (validFiles.isEmpty) {
      final response = await _post('/soil/monitoring-lahan', payload);
      final dynamic decoded = jsonDecode(response.body);
      if (response.statusCode >= 200 && response.statusCode < 300) {
        return decoded is Map<String, dynamic>
            ? decoded
            : {'success': true, 'data': decoded};
      }
      final msg = decoded is Map && decoded['message'] != null
          ? decoded['message'].toString()
          : 'Gagal menyimpan data monitoring lahan (${response.statusCode})';
      throw Exception(msg);
    }

    await AppConfig.ensureLoaded();
    final url = Uri.parse('$baseUrl/soil/monitoring-lahan');
    final request = http.MultipartRequest('POST', url);
    final token = await getToken();
    if (token != null && token.trim().isNotEmpty) {
      request.headers['Authorization'] = 'Bearer ${token.trim()}';
    }
    request.headers['Accept'] = 'application/json';
    request.headers['X-API-Key'] = AppConfig.apiKey;

    payload.forEach((key, value) {
      if (value != null) {
        request.fields[key] = value.toString();
      }
    });

    for (final entry in validFiles.entries) {
      final mimeType = lookupMimeType(entry.value.path) ?? 'image/jpeg';
      final parts = mimeType.split('/');
      request.files.add(
        await http.MultipartFile.fromPath(
          entry.key,
          entry.value.path,
          contentType: MediaType(parts[0], parts.length > 1 ? parts[1] : 'jpeg'),
        ),
      );
    }

    final streamed = await request.send().timeout(const Duration(seconds: 30));
    final response = await http.Response.fromStream(streamed);
    final dynamic decoded = jsonDecode(response.body);
    if (response.statusCode >= 200 && response.statusCode < 300) {
      return decoded is Map<String, dynamic>
          ? decoded
          : {'success': true, 'data': decoded};
    }
    final msg = decoded is Map && decoded['message'] != null
        ? decoded['message'].toString()
        : 'Gagal menyimpan data monitoring lahan (${response.statusCode})';
    throw Exception(msg);
  }

  Map<String, dynamic> _decodeResponseMap(
    http.Response response,
    String fallbackError,
  ) {
    final dynamic decoded = response.body.isNotEmpty ? jsonDecode(response.body) : {};
    if (response.statusCode >= 200 && response.statusCode < 300) {
      if (decoded is Map<String, dynamic>) {
        return decoded;
      }
      return {'success': true, 'data': decoded};
    }
    final msg = decoded is Map && decoded['message'] != null
        ? decoded['message'].toString()
        : '$fallbackError (${response.statusCode})';
    throw Exception(msg);
  }

  /// Ambil laporan keputusan RAG & arahan dari Penyuluh BPP Sumenep
  Future<List<Map<String, dynamic>>> getDecisionReports({
    String? role,
    String? desa,
    String? status,
  }) async {
    final queryParams = <String>[];
    if (role != null && role.trim().isNotEmpty) {
      queryParams.add('role=${Uri.encodeQueryComponent(role.trim())}');
    }
    if (desa != null && desa.trim().isNotEmpty) {
      queryParams.add('desa=${Uri.encodeQueryComponent(desa.trim())}');
    }
    if (status != null && status.trim().isNotEmpty) {
      queryParams.add('status=${Uri.encodeQueryComponent(status.trim())}');
    }
    final qs = queryParams.isEmpty ? '' : '?${queryParams.join('&')}';
    final response = await _fetchGet('/penyuluh/decision-reports$qs');
    if (response.statusCode >= 200 && response.statusCode < 300) {
      final decoded = jsonDecode(response.body);
      if (decoded is Map<String, dynamic> && decoded['data'] is List) {
        return (decoded['data'] as List)
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
      }
    }
    return <Map<String, dynamic>>[];
  }

  /// Tandai keputusan / arahan Penyuluh sudah dibaca atau ditindaklanjuti
  Future<Map<String, dynamic>?> acknowledgeDecisionReport(
    String reportId, {
    String status = 'ACKNOWLEDGED',
    String? notes,
  }) async {
    final response = await _put('/penyuluh/decision-reports/$reportId/status', {
      'status': status,
      if (notes != null && notes.trim().isNotEmpty) 'dinas_notes': notes.trim(),
    });
    final parsed = _decodeResponseMap(response, 'Gagal memperbarui status arahan');
    final data = parsed['data'];
    return data is Map ? Map<String, dynamic>.from(data) : parsed;
  }

  /// Kirim laporan harian kondisi lahan dari Petani ke Penyuluh Desa
  Future<Map<String, dynamic>> submitFarmerDailyLog(
    Map<String, dynamic> payload,
  ) async {
    final response = await _post('/petani/daily-log', payload);
    return _decodeResponseMap(response, 'Gagal mengirim laporan harian petani');
  }

  /// Ambil riwayat laporan harian petani
  Future<List<Map<String, dynamic>>> getFarmerDailyLogs({
    String? desa,
    String? userId,
  }) async {
    final queryParams = <String>[];
    if (desa != null && desa.trim().isNotEmpty) {
      queryParams.add('desa=${Uri.encodeQueryComponent(desa.trim())}');
    }
    if (userId != null && userId.trim().isNotEmpty) {
      queryParams.add('user_id=${Uri.encodeQueryComponent(userId.trim())}');
    }
    final qs = queryParams.isEmpty ? '' : '?${queryParams.join('&')}';
    final response = await _fetchGet('/petani/daily-log$qs');
    if (response.statusCode >= 200 && response.statusCode < 300) {
      final decoded = jsonDecode(response.body);
      if (decoded is Map<String, dynamic> && decoded['data'] is List) {
        return (decoded['data'] as List)
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
      }
    }
    return <Map<String, dynamic>>[];
  }

  /// Ambil daftar calon petani menunggu verifikasi Penyuluh (US-06)
  Future<List<Map<String, dynamic>>> getPendingFarmers() async {
    final response = await _fetchGet('/penyuluh/pending-farmers');
    if (response.statusCode >= 200 && response.statusCode < 300) {
      final decoded = jsonDecode(response.body);
      if (decoded is Map<String, dynamic> && decoded['data'] is List) {
        return (decoded['data'] as List)
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
      }
    }
    return <Map<String, dynamic>>[];
  }

  /// Verifikasi atau tolak akun petani oleh Penyuluh BPP (US-06)
  Future<Map<String, dynamic>> verifyFarmerAccount(
    String farmerId, {
    String status = 'verified',
    String? notes,
  }) async {
    final response = await _put('/penyuluh/verify-farmer/$farmerId', {
      'status': status,
      if (notes != null && notes.trim().isNotEmpty) 'notes': notes.trim(),
    });
    return _decodeResponseMap(response, 'Gagal memverifikasi akun petani');
  }

  List<Map<String, dynamic>> _extractDataList(http.Response response) {
    if (response.statusCode >= 200 && response.statusCode < 300) {
      final decoded = jsonDecode(response.body);
      if (decoded is Map && decoded['data'] is List) {
        return (decoded['data'] as List)
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
      }
    }
    return <Map<String, dynamic>>[];
  }

  // ============================================================================
  // Store 2-Step Registration, Store Settings, Harvest Absorption & Forums
  // ============================================================================

  Future<Map<String, dynamic>> getMyStoreApplication() async {
    final response = await _fetchGet('/store/my-application');
    return _decodeResponseMap(response, 'Gagal memuat status pengajuan toko');
  }

  Future<Map<String, dynamic>> getStoreVillages() async {
    try {
      final response = await _fetchGet('/store/villages');
      if (response.statusCode >= 200 && response.statusCode < 300) {
        return _decodeResponseMap(response, 'Gagal memuat daftar desa Sumenep');
      }
    } catch (_) {}
    final fallbackRes = await _fetchGet('/regions/sumenep');
    return _decodeResponseMap(fallbackRes, 'Gagal memuat daftar desa Sumenep');
  }

  Future<Map<String, dynamic>> submitStoreApplication(
    Map<String, dynamic> payload,
  ) async {
    final response = await _post('/store/apply', payload);
    return _decodeResponseMap(
      response,
      'Gagal mengaktifkan toko Penjual',
    );
  }

  Future<Map<String, dynamic>> requestB2BUpgrade(
    Map<String, dynamic> payload,
  ) async {
    final response = await _post('/store/upgrade-b2b', payload);
    return _decodeResponseMap(
      response,
      'Gagal mengajukan upgrade ke Penjual B2B',
    );
  }

  Future<Map<String, dynamic>> updateStoreSettings(
    Map<String, dynamic> payload,
  ) async {
    final response = await _put('/store/settings', payload);
    return _decodeResponseMap(response, 'Gagal memperbarui pengaturan toko');
  }

  Future<Map<String, dynamic>> updateProductPricing(
    String productId,
    Map<String, dynamic> payload,
  ) async {
    final response = await _put('/products/$productId', payload);
    return _decodeResponseMap(response, 'Gagal memperbarui harga produk');
  }

  Future<List<Map<String, dynamic>>> getNearbyHarvests() async {
    final response = await _fetchGet('/store/nearby-harvests');
    return _extractDataList(response);
  }

  Future<List<Map<String, dynamic>>> getStorePurchaseOffers() async {
    final response = await _fetchGet('/store/purchase-offers');
    return _extractDataList(response);
  }

  Future<Map<String, dynamic>> createHarvestPurchaseOffer(
    Map<String, dynamic> payload,
  ) async {
    final response = await _post('/store/purchase-offers', payload);
    return _decodeResponseMap(response, 'Gagal mengirim penawaran panen');
  }

  Future<Map<String, dynamic>> weighAndPayHarvestOffer(
    String offerId,
    double realWeightKg, {
    String? notes,
  }) async {
    final response = await _put('/store/purchase-offers/$offerId/weigh-and-pay', {
      'berat_timbang_riil_kg': realWeightKg,
      if (notes != null && notes.trim().isNotEmpty) 'notes': notes.trim(),
    });
    return _decodeResponseMap(response, 'Gagal menyelesaikan timbang ulang');
  }

  Future<List<Map<String, dynamic>>> getFarmerHarvestReports() async {
    final response = await _fetchGet('/petani/harvest-reports');
    return _extractDataList(response);
  }

  Future<Map<String, dynamic>> submitFarmerHarvestReport(
    Map<String, dynamic> payload,
  ) async {
    final response = await _post('/petani/harvest-reports', payload);
    return _decodeResponseMap(response, 'Gagal mengirim siaran panen');
  }

  Future<List<Map<String, dynamic>>> getFarmerPurchaseOffers() async {
    final response = await _fetchGet('/petani/purchase-offers');
    return _extractDataList(response);
  }

  Future<Map<String, dynamic>> respondToPurchaseOffer(
    String offerId,
    String status,
  ) async {
    final response = await _put('/petani/purchase-offers/$offerId/respond', {
      'status': status,
    });
    return _decodeResponseMap(response, 'Gagal merespon tawaran panen');
  }

  Future<Map<String, dynamic>> getStoreApplicationsForPpl() async {
    final response = await _fetchGet('/penyuluh/store-applications');
    return _decodeResponseMap(response, 'Gagal memuat antrean pembukaan toko');
  }

  Future<Map<String, dynamic>> verifyB2BUpgradeByPpl(
    String id,
    String status, {
    String? reason,
  }) async {
    final response = await _put('/penyuluh/stores/$id/verify-b2b', {
      'status': status,
      if (reason != null && reason.trim().isNotEmpty)
        'rejection_reason': reason.trim(),
    });
    return _decodeResponseMap(response, 'Gagal memverifikasi upgrade Penjual B2B');
  }

  Future<Map<String, dynamic>> verifyStoreApplicationByPpl(
    String id,
    String status, {
    String? reason,
  }) =>
      verifyB2BUpgradeByPpl(id, status, reason: reason);

  Future<Map<String, dynamic>> updateVillageStoreQuota(
    Map<String, dynamic> payload,
  ) async {
    final response = await _put('/penyuluh/village-store-quota', payload);
    return _decodeResponseMap(response, 'Gagal memperbarui kuota toko desa');
  }

  Future<List<Map<String, dynamic>>> getVillageForumPosts({int? villageId}) async {
    final qs = villageId != null ? '?village_id=$villageId' : '';
    final response = await _fetchGet('/penyuluh/village-forum$qs');
    return _extractDataList(response);
  }

  Future<Map<String, dynamic>> createVillageForumPost(
    Map<String, dynamic> payload,
  ) async {
    final response = await _post('/penyuluh/village-forum', payload);
    return _decodeResponseMap(response, 'Gagal mengirim pesan forum desa');
  }

  Future<List<Map<String, dynamic>>> getInterPplForumPosts() async {
    final response = await _fetchGet('/penyuluh/inter-ppl-forum');
    return _extractDataList(response);
  }

  Future<Map<String, dynamic>> createInterPplForumPost(
    Map<String, dynamic> payload,
  ) async {
    final response = await _post('/penyuluh/inter-ppl-forum', payload);
    return _decodeResponseMap(response, 'Gagal mengirim diskusi antar-PPL');
  }

  Future<List<Map<String, dynamic>>> getFertilizerAllocations() async {
    final response = await _fetchGet('/penyuluh/fertilizer-subsidies');
    return _extractDataList(response);
  }

  Future<Map<String, dynamic>> proposeFertilizerAllocation(
    Map<String, dynamic> payload,
  ) async {
    final response = await _post('/penyuluh/fertilizer-request', payload);
    return _decodeResponseMap(response, 'Gagal mengajukan pupuk subsidi');
  }

  Future<Map<String, dynamic>> generatePenyuluhRagDecision(
    Map<String, dynamic> payload,
  ) async {
    final response = await _post('/penyuluh/rag-decision', payload);
    return _decodeResponseMap(response, 'Gagal menyintesis keputusan RAG');
  }

  Future<Map<String, dynamic>> dispatchPenyuluhRagDecision(
    Map<String, dynamic> payload,
  ) async {
    final response = await _post('/penyuluh/dispatch-decision', payload);
    return _decodeResponseMap(response, 'Gagal mengirim keputusan RAG');
  }

  // ============================================================================
  // 2-TIER SUPPLY CHAIN, PRO-RATA DEFICIT, B2B OPEN BID & HYBRID REFUND
  // ============================================================================

  Future<Map<String, dynamic>> declareFarmerHarvested(
    String reportId, {
    required double realisasiPanenKg,
    String? catatan,
  }) async {
    final response = await _post(
      '/petani/harvest-reports/$reportId/declare-harvested',
      {
        'realisasi_panen_kg': realisasiPanenKg,
        if (catatan != null && catatan.trim().isNotEmpty) 'catatan': catatan.trim(),
      },
    );
    return _decodeResponseMap(response, 'Gagal mengumumkan realisasi panen');
  }

  Future<List<Map<String, dynamic>>> fetchB2BLots({
    String? processingState,
  }) async {
    final qs = (processingState != null && processingState.isNotEmpty)
        ? '?processing_state=$processingState'
        : '';
    final response = await _fetchGet('/b2b/lots$qs');
    return _extractDataList(response);
  }

  Future<List<Map<String, dynamic>>> fetchB2BLotBids() async {
    final response = await _fetchGet('/b2b/bids');
    return _extractDataList(response);
  }

  Future<Map<String, dynamic>> placeB2BLotBid(
    String productId, {
    required double bidQtyKg,
    double? bidPricePerKg,
    String fulfillmentMethod = 'DIANTAR_PENJUAL',
    String? deliveryAddress,
    bool payImmediately = false,
  }) async {
    final response = await _post('/b2b/lots/$productId/bid', {
      'bid_qty_kg': bidQtyKg,
      'bid_price_per_kg': ?bidPricePerKg,
      'fulfillment_method': fulfillmentMethod,
      if (deliveryAddress != null && deliveryAddress.trim().isNotEmpty)
        'delivery_address': deliveryAddress.trim(),
      'pay_immediately': payImmediately,
    });
    return _decodeResponseMap(response, 'Gagal mengajukan tawaran lot B2B');
  }

  Future<Map<String, dynamic>> updateB2BLotBidStatus(
    String bidId,
    String status,
  ) async {
    final response = await _put('/b2b/bids/$bidId/status', {'status': status});
    return _decodeResponseMap(response, 'Gagal memperbarui status tawaran B2B');
  }

  Future<Map<String, dynamic>> convertProductRemainderToRetail(
    String productId, {
    double? retailPricePerKg,
    int? discountPercent,
  }) async {
    final response = await _put('/products/$productId/convert-remainder-to-retail', {
      'retail_price_per_kg': ?retailPricePerKg,
      'discount_percent': ?discountPercent,
    });
    return _decodeResponseMap(
      response,
      'Gagal mengalihkan sisa stok B2B ke katalog retail',
    );
  }

  Future<Map<String, dynamic>> cancelOrderWithRefund(
    String orderId, {
    String cancelledBy = 'BUYER',
    String? reason,
  }) async {
    final response = await _post('/orders/$orderId/cancel-with-refund', {
      'cancelled_by': cancelledBy,
      if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
    });
    return _decodeResponseMap(
      response,
      'Gagal membatalkan pesanan & menghitung refund',
    );
  }

  Future<Map<String, dynamic>> cancelB2BBidWithRefund(
    String bidId, {
    String cancelledBy = 'BUYER',
    String? reason,
  }) async {
    final response = await _post('/b2b/bids/$bidId/cancel-with-refund', {
      'cancelled_by': cancelledBy,
      if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
    });
    return _decodeResponseMap(
      response,
      'Gagal membatalkan kontrak B2B',
    );
  }
}

