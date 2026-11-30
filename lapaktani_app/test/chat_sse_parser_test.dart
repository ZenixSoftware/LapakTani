import 'package:flutter_test/flutter_test.dart';
import 'package:lapaktani_app/features/chat/services/chat_sse_parser.dart';

void main() {
  group('SseLineParser', () {
    test('parses split chunks, CRLF, comments, and multiple events', () {
      final parser = SseLineParser();

      expect(parser.addChunk(': heartbeat\r\n\r\n'), isEmpty);

      final part1 = parser.addChunk('event: chat:message\r\ndata: {"id":"m1",');
      expect(part1, isEmpty);

      final part2 = parser.addChunk(
        '"body":"Halo Penyuluh"}\r\n\r\nevent: chat:typing\ndata: {"is_typing":true}\n\n',
      );
      expect(part2.length, 2);
      expect(part2[0].event, 'chat:message');
      expect(part2[0].data, '{"id":"m1","body":"Halo Penyuluh"}');
      expect(part2[1].event, 'chat:typing');
      expect(part2[1].data, '{"is_typing":true}');
    });

    test('joins multiline data blocks and defaults to message event', () {
      final parser = SseLineParser();
      final events = parser.addChunk('data: line1\ndata: line2\n\n');
      expect(events.length, 1);
      expect(events.first.event, 'message');
      expect(events.first.data, 'line1\nline2');
    });
  });
}
