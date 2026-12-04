import 'package:hr_app_demo/core/utils/safe_cubit.dart';
import 'training_state.dart';
import 'package:hr_core/features/training/domain/errors/training_exception.dart';
import 'package:hr_core/features/training/domain/repositories/training_repository.dart';

class TrainingCubit extends SafeCubit<TrainingState> {
  final TrainingRepository _repository;

  TrainingCubit(this._repository) : super(TrainingInitial());

  Future<void> loadData() async {
    if (!isClosed) { emit(TrainingLoading()); }
    try {
      final available = await _repository.getAvailableCourses();
      final enrolled = await _repository.getMyEnrollments();
      final certs = await _repository.getCertifications();
      final pending = await _repository.getPendingMandatoryCourses();
      
      if (!isClosed) { emit(TrainingLoaded(
        availableCourses: available,
        myEnrollments: enrolled,
        certifications: certs,
        pendingMandatory: pending,
      )); }
    } catch (e) {
      if (!isClosed) { emit(TrainingError(_friendlyMessage(e))); }
    }
  }

  Future<void> enroll(String courseId) async {
    if (state is! TrainingLoaded) return;
    final currentState = state as TrainingLoaded;
    if (!isClosed) { emit(currentState.copyWith(isEnrolling: true, enrollError: null)); }
    try {
      await _repository.enroll(courseId);
      final available = await _repository.getAvailableCourses();
      final enrolled = await _repository.getMyEnrollments();
      final pending = await _repository.getPendingMandatoryCourses();
      
      if (!isClosed) { emit(currentState.copyWith(
        isEnrolling: false,
        availableCourses: available,
        myEnrollments: enrolled,
        pendingMandatory: pending,
      )); }
    } catch (e) {
      if (!isClosed) { emit(currentState.copyWith(isEnrolling: false, enrollError: _friendlyMessage(e))); }
    }
  }

  /// Update the caller's progress on an enrollment (0–1). The backend
  /// derives the status; reaching 1.0 completes the course.
  Future<void> updateProgress(String enrollmentId, double percent) async {
    if (state is! TrainingLoaded) return;
    final currentState = state as TrainingLoaded;
    if (!isClosed) { emit(currentState.copyWith(isUpdatingProgress: true, progressError: null)); }
    try {
      await _repository.updateProgress(enrollmentId, percent);
      final enrolled = await _repository.getMyEnrollments();
      if (!isClosed) { emit(currentState.copyWith(
        isUpdatingProgress: false,
        myEnrollments: enrolled,
      )); }
    } catch (e) {
      if (!isClosed) { emit(currentState.copyWith(isUpdatingProgress: false, progressError: _friendlyMessage(e))); }
    }
  }

  /// Maps a typed [TrainingException] to the localisation key the UI shows;
  /// unknown errors fall back to their message so nothing is ever swallowed.
  String _friendlyMessage(Object e) {
    if (e is TrainingException) return e.messageKey;
    return e.toString();
  }
}
