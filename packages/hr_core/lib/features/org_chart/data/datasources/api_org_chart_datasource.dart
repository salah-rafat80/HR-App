import 'package:dio/dio.dart';
import 'package:hr_core/features/org_chart/domain/entities/org_chart_entities.dart';
import 'package:hr_core/features/org_chart/domain/errors/org_chart_exception.dart';
import 'org_chart_datasource.dart';

/// Real Org Chart datasource: `GET /org-chart`.
///
/// The backend returns the tree nested under `roots`, each node carrying
/// `directReports`. This datasource parses that contract strictly and
/// flattens it depth-first into the [OrgNode] list the repository
/// interface promises. Anything that does not match the contract is an
/// [OrgChartException] with code `malformed_contract` — never a silent
/// empty list, never hardcoded fallback data.
class ApiOrgChartDataSource implements OrgChartDataSource {
  final Dio dio;

  ApiOrgChartDataSource({required this.dio});

  @override
  Future<List<OrgNode>> getOrgChart() async {
    try {
      final response = await dio.get('/org-chart');
      final json = response.data;
      if (json is! Map<String, dynamic>) {
        throw const OrgChartException(
            'malformed_contract', 'error_invalid_response');
      }
      final roots = json['roots'];
      if (roots is! List) {
        throw const OrgChartException(
            'malformed_contract', 'error_invalid_response');
      }
      final nodes = <OrgNode>[];
      for (final root in roots) {
        _flattenNode(root, nodes, seenIds: <String>{});
      }
      return nodes;
    } on DioException catch (e) {
      throw _mapDioException(e);
    } catch (e) {
      if (e is OrgChartException) rethrow;
      throw const OrgChartException('server_error', 'error_server');
    }
  }

  /// Depth-first flatten; `seenIds` guards against a malformed payload
  /// that repeats a node (a cycle in the JSON would otherwise loop forever).
  void _flattenNode(dynamic json, List<OrgNode> out,
      {required Set<String> seenIds}) {
    final node = _parseNodeOrThrow(json);
    if (!seenIds.add(node.id)) {
      throw const OrgChartException(
          'malformed_contract', 'error_invalid_response');
    }
    out.add(node);
    final children = json['directReports'];
    if (children is! List) {
      throw const OrgChartException(
          'malformed_contract', 'error_invalid_response');
    }
    for (final child in children) {
      _flattenNode(child, out, seenIds: seenIds);
    }
  }

  OrgNode _parseNodeOrThrow(dynamic json) {
    try {
      if (json is! Map<String, dynamic>) {
        throw const OrgChartException(
            'malformed_contract', 'error_invalid_response');
      }
      final id = json['id'];
      final name = json['name'];
      if (id is! String ||
          id.trim().isEmpty ||
          name is! String ||
          name.trim().isEmpty) {
        throw const OrgChartException(
            'malformed_contract', 'error_invalid_response');
      }
      final employeeCode = json['employeeCode'];
      final role = json['role'];
      final title = json['title'];
      final department = json['department'];
      final managerId = json['managerId'];
      for (final field in [employeeCode, role, title, department, managerId]) {
        if (field != null && field is! String) {
          throw const OrgChartException(
              'malformed_contract', 'error_invalid_response');
        }
      }
      return OrgNode(
        id: id,
        employeeName: name,
        employeeCode: employeeCode as String?,
        role: role as String?,
        title: (title as String?) ?? '',
        department: (department as String?) ?? '',
        managerId: managerId as String?,
      );
    } catch (e) {
      if (e is OrgChartException) rethrow;
      throw const OrgChartException(
          'malformed_contract', 'error_invalid_response');
    }
  }

  OrgChartException _mapDioException(DioException e) {
    if (e.type == DioExceptionType.connectionTimeout ||
        e.type == DioExceptionType.receiveTimeout ||
        e.type == DioExceptionType.sendTimeout ||
        e.type == DioExceptionType.connectionError) {
      return const OrgChartException('network_error', 'error_network');
    }

    final statusCode = e.response?.statusCode;
    if (statusCode == 400) {
      return const OrgChartException('bad_request', 'error_bad_request');
    }
    if (statusCode == 401) {
      return const OrgChartException('unauthorized', 'error_unauthorized');
    }
    if (statusCode == 403) {
      return const OrgChartException('forbidden', 'error_forbidden');
    }
    if (statusCode == 404) {
      return const OrgChartException('not_found', 'error_not_found');
    }

    return const OrgChartException('server_error', 'error_server');
  }
}
