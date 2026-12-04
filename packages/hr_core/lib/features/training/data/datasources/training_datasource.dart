import '../entities/training_entities.dart';

/// Data-source contract for Training. Implemented by
/// [ApiTrainingDataSource]. The old [FakeTrainingDataSource] was deleted
/// with this change — no fake training data remains in the tree, and it
/// must never be re-registered in DI.
abstract class TrainingDataSource {
  Future<List<TrainingCourse>> getAllCourses();
  Future<List<TrainingEnrollment>> getMyEnrollments();
  Future<void> enroll(String courseId);
  Future<void> updateProgress(String enrollmentId, double percent);
  Future<List<Certification>> getCertifications();
  Future<TrainingCourse> createCourse({
    required String title,
    String? description,
    required TrainingCategory category,
    required int durationDays,
    bool isMandatory = false,
  });
  Future<List<TrainingEnrollment>> getAllEnrollments();
}
