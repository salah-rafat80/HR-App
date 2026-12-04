import '../entities/training_entities.dart';

abstract class TrainingRepository {
  /// Every active course, annotated with the caller's enrollment.
  Future<List<TrainingCourse>> getAllCourses();

  /// Courses the caller is not enrolled in yet.
  Future<List<TrainingCourse>> getAvailableCourses();

  /// The caller's enrollments, with course + progress + status.
  Future<List<TrainingEnrollment>> getMyEnrollments();

  Future<void> enroll(String courseId);

  /// `percent` is 0–1. The backend derives the status from it
  /// (0 → enrolled, 1–99 → in progress, 1.0 → completed).
  Future<void> updateProgress(String enrollmentId, double percent);

  /// Derived from completed enrollments — never stored.
  Future<List<Certification>> getCertifications();

  /// Mandatory courses the caller has not enrolled in yet.
  Future<List<TrainingCourse>> getPendingMandatoryCourses();

  /// HR admin only on the backend; the route rejects other roles.
  Future<TrainingCourse> createCourse({
    required String title,
    String? description,
    required TrainingCategory category,
    required int durationDays,
    bool isMandatory = false,
  });

  /// HR overview: every enrollment (HR roles), or the caller's reporting
  /// subtree (manager / team lead). Employees are rejected by the backend
  /// and must use [getMyEnrollments].
  Future<List<TrainingEnrollment>> getAllEnrollments();
}
