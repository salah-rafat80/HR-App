import 'package:hr_core/features/training/domain/entities/training_entities.dart';
import 'package:hr_core/features/training/domain/repositories/training_repository.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;
import '../../../../core/bloc/web_cubits.dart';

/// Everything the web Training screen needs in one load.
class TrainingWebData {
  final List<TrainingCourse> courses;
  final List<TrainingEnrollment> myEnrollments;

  /// HR overview rows. Empty when the caller may not view them
  /// (employees) — the screen hides the tab in that case.
  final List<TrainingEnrollment> allEnrollments;

  const TrainingWebData({
    required this.courses,
    required this.myEnrollments,
    this.allEnrollments = const [],
  });
}

Future<TrainingWebData> _fetchTrainingData(
  TrainingRepository repo,
  bool viewAll,
) async {
  final courses = await repo.getAllCourses();
  final mine = await repo.getMyEnrollments();
  final all =
      viewAll ? await repo.getAllEnrollments() : <TrainingEnrollment>[];
  return TrainingWebData(
    courses: courses,
    myEnrollments: mine,
    allEnrollments: all,
  );
}

/// Web Training cubit — same shape as [OrgChartCubit].
///
/// Loads courses + the caller's enrollments (+ the HR overview when the
/// caller may see it) and reloads silently whenever the backend reports a
/// `TrainingCourse` / `TrainingEnrollment` change, so a course created by
/// another admin shows up without a manual refresh. Actions (enroll,
/// progress, create) reload through [WebCubit.load] on success and let the
/// error propagate so the screen can show it.
class TrainingCubit extends WebCubit<TrainingWebData> {
  final TrainingRepository _repo;
  final io.Socket _socket;
  final bool canManageCourses;
  final bool canViewAllEnrollments;

  TrainingCubit(
    this._repo,
    this._socket, {
    required this.canManageCourses,
    required this.canViewAllEnrollments,
  }) : super(() => _fetchTrainingData(_repo, canViewAllEnrollments)) {
    _socket.on('entity.updated', _onEntityUpdated);
  }

  void _onEntityUpdated(data) {
    if (data is Map &&
        (data['entity'] == 'TrainingCourse' ||
            data['entity'] == 'TrainingEnrollment') &&
        !isClosed) {
      _loadSilently();
    }
  }

  Future<void> _loadSilently() async {
    try {
      final data = await fetchData();
      if (!isClosed) emit(WebSuccess<TrainingWebData>(data));
    } catch (_) {}
  }

  Future<void> enroll(String courseId) async {
    await _repo.enroll(courseId);
    await load();
  }

  Future<void> updateProgress(String enrollmentId, double percent) async {
    await _repo.updateProgress(enrollmentId, percent);
    await load();
  }

  Future<void> createCourse({
    required String title,
    String? description,
    required TrainingCategory category,
    required int durationDays,
    bool isMandatory = false,
  }) async {
    await _repo.createCourse(
      title: title,
      description: description,
      category: category,
      durationDays: durationDays,
      isMandatory: isMandatory,
    );
    await load();
  }

  @override
  Future<void> close() {
    _socket.off('entity.updated', _onEntityUpdated);
    return super.close();
  }
}
