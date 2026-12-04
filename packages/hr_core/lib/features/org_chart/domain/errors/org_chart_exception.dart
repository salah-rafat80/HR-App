/// Error type for the Org Chart feature.
///
/// Mirrors [AnnouncementException]: a stable `code` the UI can map to a
/// user-facing message, plus the localisation `messageKey` used by the
/// existing error-handling conventions.
class OrgChartException implements Exception {
  final String code;
  final String messageKey;

  const OrgChartException(this.code, this.messageKey);

  @override
  String toString() => 'OrgChartException($code): $messageKey';
}
