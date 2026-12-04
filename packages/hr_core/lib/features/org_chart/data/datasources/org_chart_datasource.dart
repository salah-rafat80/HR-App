import '../../domain/entities/org_chart_entities.dart';

/// Contract for fetching the organisation chart.
///
/// Implementations return the chart as a **flat** list of nodes (parents
/// before their children, depth-first). The tree shape is rebuilt by the
/// presentation layer from [OrgNode.managerId], exactly as the mobile
/// [OrgChartCubit] already does — so callers never depend on the
/// backend's nesting.
abstract class OrgChartDataSource {
  Future<List<OrgNode>> getOrgChart();
}
