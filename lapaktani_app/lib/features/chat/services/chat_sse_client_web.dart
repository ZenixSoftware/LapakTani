import 'dart:async';
import 'dart:js_interop';
import 'dart:js_interop_unsafe';

import 'chat_sse_parser.dart';

typedef SseEventCallback = void Function(SseEvent event);
typedef SseVoidCallback = void Function();
typedef SseErrorCallback = void Function(Object error, int? statusCode);

typedef CancelSseFn = void Function();

@JS('AbortController')
extension type _AbortController._(JSObject _) implements JSObject {
  external factory _AbortController();
  external JSObject get signal;
  external void abort();
}

@JS('TextDecoder')
extension type _TextDecoder._(JSObject _) implements JSObject {
  external factory _TextDecoder([String utfLabel]);
  external String decode(JSAny? input, [JSObject? options]);
}

@JS('fetch')
external JSPromise<JSObject> _jsFetch(String input, JSObject init);

CancelSseFn connectChatSse({
  required String url,
  required Map<String, String> headers,
  required SseEventCallback onEvent,
  SseVoidCallback? onOpen,
  SseErrorCallback? onError,
  SseVoidCallback? onDone,
}) {
  final controller = _AbortController();
  final parser = SseLineParser();
  var cancelled = false;

  Future<void> start() async {
    try {
      final headersObj = JSObject();
      headers.forEach((k, v) {
        headersObj.setProperty(k.toJS, v.toJS);
      });

      final initObj = JSObject();
      initObj.setProperty('method'.toJS, 'GET'.toJS);
      initObj.setProperty('headers'.toJS, headersObj);
      initObj.setProperty('signal'.toJS, controller.signal);

      final response = await _jsFetch(url, initObj).toDart;
      if (cancelled) return;

      final ok = (response.getProperty<JSBoolean?>('ok'.toJS)?.toDart) ?? false;
      final status = (response.getProperty<JSNumber?>('status'.toJS)?.toDartInt) ?? 0;
      final body = response.getProperty<JSObject?>('body'.toJS);

      if (!ok || body == null) {
        onError?.call(Exception('SSE HTTP $status'), status);
        return;
      }

      onOpen?.call();

      final reader = body.callMethod<JSObject>('getReader'.toJS);
      final decoder = _TextDecoder('utf-8');
      final decodeOpts = JSObject()..setProperty('stream'.toJS, true.toJS);

      while (!cancelled) {
        final result = await reader.callMethod<JSPromise<JSObject>>('read'.toJS).toDart;
        if (cancelled) break;

        final done = (result.getProperty<JSBoolean?>('done'.toJS)?.toDart) ?? true;
        if (done) {
          onDone?.call();
          break;
        }

        final value = result.getProperty<JSAny?>('value'.toJS);
        if (value != null) {
          final chunk = decoder.decode(value, decodeOpts);
          for (final evt in parser.addChunk(chunk)) {
            onEvent(evt);
          }
        }
      }
    } catch (e) {
      if (!cancelled) {
        onError?.call(e, null);
      }
    }
  }

  start();

  return () {
    cancelled = true;
    try {
      controller.abort();
    } catch (_) {}
  };
}
