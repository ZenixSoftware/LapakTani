class SseEvent {
  final String event;
  final String data;

  const SseEvent({required this.event, required this.data});
}

class SseLineParser {
  String _buffer = '';
  String _currentEvent = 'message';
  final List<String> _dataLines = [];

  List<SseEvent> addChunk(String chunk) {
    if (chunk.isEmpty) return const [];
    _buffer += chunk.replaceAll('\r\n', '\n').replaceAll('\r', '\n');

    final events = <SseEvent>[];
    while (true) {
      final newlineIdx = _buffer.indexOf('\n');
      if (newlineIdx == -1) break;

      final line = _buffer.substring(0, newlineIdx);
      _buffer = _buffer.substring(newlineIdx + 1);

      if (line.isEmpty) {
        if (_dataLines.isNotEmpty) {
          events.add(
            SseEvent(
              event: _currentEvent,
              data: _dataLines.join('\n'),
            ),
          );
        }
        _currentEvent = 'message';
        _dataLines.clear();
        continue;
      }

      if (line.startsWith(':')) {
        continue;
      }

      if (line.startsWith('event:')) {
        _currentEvent = line.substring(6).trim();
      } else if (line.startsWith('data:')) {
        final rawData = line.substring(5);
        _dataLines.add(rawData.startsWith(' ') ? rawData.substring(1) : rawData);
      }
    }

    return events;
  }

  void reset() {
    _buffer = '';
    _currentEvent = 'message';
    _dataLines.clear();
  }
}
