import 'dart:async';
import 'dart:convert';
import 'package:http/http.dart' as http;
import 'chat_sse_parser.dart';

typedef SseEventCallback = void Function(SseEvent event);
typedef SseVoidCallback = void Function();
typedef SseErrorCallback = void Function(Object error, int? statusCode);

typedef CancelSseFn = void Function();

CancelSseFn connectChatSse({
  required String url,
  required Map<String, String> headers,
  required SseEventCallback onEvent,
  SseVoidCallback? onOpen,
  SseErrorCallback? onError,
  SseVoidCallback? onDone,
}) {
  final client = http.Client();
  final parser = SseLineParser();
  var cancelled = false;
  StreamSubscription<String>? sub;

  Future<void> start() async {
    try {
      final request = http.Request('GET', Uri.parse(url));
      request.headers.addAll(headers);
      final response = await client.send(request);
      if (cancelled) {
        client.close();
        return;
      }
      if (response.statusCode < 200 || response.statusCode >= 300) {
        onError?.call(
          Exception('SSE HTTP ${response.statusCode}'),
          response.statusCode,
        );
        client.close();
        return;
      }

      onOpen?.call();

      sub = response.stream.transform(utf8.decoder).listen(
        (chunk) {
          if (cancelled) return;
          for (final evt in parser.addChunk(chunk)) {
            onEvent(evt);
          }
        },
        onError: (Object err) {
          if (!cancelled) {
            onError?.call(err, null);
          }
        },
        onDone: () {
          if (!cancelled) {
            onDone?.call();
          }
        },
        cancelOnError: true,
      );
    } catch (e) {
      if (!cancelled) {
        onError?.call(e, null);
      }
    }
  }

  start();

  return () {
    cancelled = true;
    sub?.cancel();
    client.close();
  };
}
