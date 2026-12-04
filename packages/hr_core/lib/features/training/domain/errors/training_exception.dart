/// Error type for the Training feature.
///
/// Mirrors [AnnouncementException]: a stable `code` the UI can map to a
/// user-facing message, plus the localisation `messageKey` used by the
/// existing error-handling conventions.
class TrainingException implements Exception {
  final String code;
  final String messageKey;

  const TrainingException(this.code, this.messageKey);

  @override
  String toString() => 'TrainingException($code): $messageKey';
}
