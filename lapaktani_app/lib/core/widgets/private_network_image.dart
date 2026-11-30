import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

import '../config/app_config.dart';
import '../services/api_service.dart';
import '../services/private_file_url.dart';

/// Displays an image that may be a private identity document.
///
/// Public URLs render with [Image.network]. Private documents
/// (`/api/files/private/...`) are downloaded with `Authorization: Bearer <token>`
/// and `X-API-Key`, then rendered from memory — bytes are never written to disk
/// or the shared image cache.
class PrivateNetworkImage extends StatefulWidget {
  const PrivateNetworkImage({
    super.key,
    required this.url,
    this.width,
    this.height,
    this.fit = BoxFit.cover,
    this.placeholder,
    this.errorWidget,
  });

  final String? url;
  final double? width;
  final double? height;
  final BoxFit fit;
  final Widget? placeholder;
  final Widget? errorWidget;

  @override
  State<PrivateNetworkImage> createState() => _PrivateNetworkImageState();
}

class _PrivateNetworkImageState extends State<PrivateNetworkImage> {
  Future<Uint8List>? _bytesFuture;

  @override
  void initState() {
    super.initState();
    _prepare();
  }

  @override
  void didUpdateWidget(covariant PrivateNetworkImage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.url != widget.url) _prepare();
  }

  void _prepare() {
    final privateUrl = resolvePrivateFileUrl(widget.url, AppConfig.baseUrl);
    _bytesFuture = privateUrl == null ? null : _download(privateUrl);
  }

  static Future<Uint8List> _download(String url) async {
    await AppConfig.ensureLoaded();
    final token = await ApiService().getToken();
    final response = await http.get(
      Uri.parse(url),
      headers: {
        'X-API-Key': AppConfig.apiKey,
        'Accept': 'image/*',
        if (token != null && token.trim().isNotEmpty)
          'Authorization': 'Bearer ${token.trim()}',
      },
    ).timeout(const Duration(seconds: 20));
    if (response.statusCode != 200) {
      throw Exception('HTTP ${response.statusCode}');
    }
    return response.bodyBytes;
  }

  Widget get _error =>
      widget.errorWidget ??
      SizedBox(
        width: widget.width,
        height: widget.height,
        child: const Center(child: Icon(Icons.lock_outline, size: 20)),
      );

  @override
  Widget build(BuildContext context) {
    final url = widget.url;
    if (url == null || url.trim().isEmpty) return _error;

    if (_bytesFuture == null) {
      return Image.network(
        url,
        width: widget.width,
        height: widget.height,
        fit: widget.fit,
        errorBuilder: (_, _, _) => _error,
      );
    }

    return FutureBuilder<Uint8List>(
      future: _bytesFuture,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return widget.placeholder ??
              SizedBox(
                width: widget.width,
                height: widget.height,
                child: const Center(
                  child: SizedBox(
                    width: 16,
                    height: 16,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  ),
                ),
              );
        }
        if (snapshot.hasError || !snapshot.hasData) return _error;
        return Image.memory(
          snapshot.data!,
          width: widget.width,
          height: widget.height,
          fit: widget.fit,
          gaplessPlayback: true,
          errorBuilder: (_, _, _) => _error,
        );
      },
    );
  }
}
