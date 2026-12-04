import 'package:hr_app_demo/core/utils/safe_cubit.dart';
import 'package:hr_core/features/org_chart/domain/errors/org_chart_exception.dart';
import 'package:hr_core/features/org_chart/domain/entities/org_chart_entities.dart';
import 'package:hr_core/features/org_chart/domain/repositories/org_chart_repository.dart';

abstract class OrgChartState {}

class OrgChartInitial extends OrgChartState {}
class OrgChartLoading extends OrgChartState {}
class OrgChartLoaded extends OrgChartState {
  final List<OrgNode> nodes;
  final List<OrgNode> roots;
  final Map<String, List<OrgNode>> childrenMap;

  OrgChartLoaded({required this.nodes, required this.roots, required this.childrenMap});

  /// First root, for callers that only need a single top node.
  OrgNode? get rootNode => roots.isEmpty ? null : roots.first;
}
class OrgChartError extends OrgChartState {
  final String message;
  OrgChartError(this.message);
}

class OrgChartCubit extends SafeCubit<OrgChartState> {
  final OrgChartRepository _repository;

  OrgChartCubit(this._repository) : super(OrgChartInitial());

  Future<void> fetchData() async {
    emit(OrgChartLoading());
    try {
      final nodes = await _repository.getOrgChart();

      final ids = nodes.map((n) => n.id).toSet();
      final roots = <OrgNode>[];
      final childrenMap = <String, List<OrgNode>>{};

      for (final node in nodes) {
        final managerId = node.managerId;
        // A node is a root when it has no manager or its manager is not
        // in the visible set (broken chain / scoped view).
        if (managerId == null || !ids.contains(managerId)) {
          roots.add(node);
        } else {
          childrenMap.putIfAbsent(managerId, () => []).add(node);
        }
      }

      emit(OrgChartLoaded(nodes: nodes, roots: roots, childrenMap: childrenMap));
    } on OrgChartException catch (e) {
      emit(OrgChartError(_friendlyMessage(e.code)));
    } catch (_) {
      emit(OrgChartError(_friendlyMessage('server_error')));
    }
  }

  String _friendlyMessage(String code) {
    switch (code) {
      case 'network_error':
        return 'No internet connection. Check your connection and try again.';
      case 'unauthorized':
        return 'Your session expired. Please log in again.';
      case 'forbidden':
        return 'You do not have permission to view the organization chart.';
      default:
        return 'Could not load the organization chart. Please try again.';
    }
  }
}
