import 'package:hr_core/features/org_chart/domain/entities/org_chart_entities.dart';
import 'package:hr_core/features/org_chart/domain/repositories/org_chart_repository.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;
import '../../../../core/bloc/web_cubits.dart';

/// Web Org Chart cubit — same shape as [TeamKpiCubit].
///
/// Loads the real chart from [OrgChartRepository] (which calls
/// `GET /org-chart`) and reloads silently whenever the backend reports a
/// `User` change, so a hierarchy edit made in System Config shows up
/// without a manual refresh.
class OrgChartCubit extends WebCubit<List<OrgNode>> {
  final OrgChartRepository _repo;
  final io.Socket _socket;

  OrgChartCubit(this._repo, this._socket) : super(() => _repo.getOrgChart()) {
    _socket.on('entity.updated', _onEntityUpdated);
  }

  void _onEntityUpdated(data) {
    if (data is Map && data['entity'] == 'User' && !isClosed) {
      _loadSilently();
    }
  }

  Future<void> _loadSilently() async {
    try {
      final data = await fetchData();
      if (!isClosed) emit(WebSuccess<List<OrgNode>>(data));
    } catch (_) {}
  }

  @override
  Future<void> close() {
    _socket.off('entity.updated', _onEntityUpdated);
    return super.close();
  }
}
