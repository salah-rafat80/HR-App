import '../../domain/entities/training_entities.dart';
import '../../domain/repositories/training_repository.dart';
import '../datasources/training_datasource.dart';

class TrainingRepositoryImpl implements TrainingRepository {
  final TrainingDataSource _dataSource;

  TrainingRepositoryImpl(this._dataSource);

  @override
  Future<List<TrainingCourse>> getAllCourses() =>
      _dataSource.getAllCourses();

  @override
  Future<List<TrainingCourse>> getAvailableCourses() async {
    final courses = await _dataSource.getAllCourses();
    return courses.where((c) => !c.isEnrolled).toList();
  }

  @override
  Future<List<TrainingEnrollment>> getMyEnrollments() =>
      _dataSource.getMyEnrollments();

  @override
  Future<void> enroll(String courseId) => _dataSource.enroll(courseId);

  @override
  Future<void> updateProgress(String enrollmentId, double percent) =>
      _dataSource.updateProgress(enrollmentId, percent);

  @override
  Future<List<Certification>> getCertifications() =>
      _dataSource.getCertifications();

  @override
  Future<List<TrainingCourse>> getPendingMandatoryCourses() async {
    final courses = await getAvailableCourses();
    return courses.where((c) => c.isMandatory).toList();
  }

  @override
  Future<TrainingCourse> createCourse({
    required String title,
    String? description,
    required TrainingCategory category,
    required int durationDays,
    bool isMandatory = false,
  }) =>
      _dataSource.createCourse(
        title: title,
        description: description,
        category: category,
        durationDays: durationDays,
        isMandatory: isMandatory,
      );

  @override
  Future<List<TrainingEnrollment>> getAllEnrollments() =>
      _dataSource.getAllEnrollments();
}
