enum TrainingCategory { technical, softSkills, compliance, leadership }

enum TrainingEnrollmentStatus { enrolled, inProgress, completed }

/// A course from `GET /training/courses`.
///
/// `durationDays` matches the `TrainingCourse.durationDays` database column
/// (the old fake used hours; the live column is days, so the entity follows
/// the database, not the fake). `progressPercent` is the *caller's own*
/// progress on this course, 0–1; it is 0 and [enrollmentId] is null when
/// the caller is not enrolled.
class TrainingCourse {
  final String id;
  final String title;
  final String? description;
  final TrainingCategory category;
  final int durationDays;
  final bool isMandatory;
  final bool isActive;
  final bool isEnrolled;
  final double progressPercent;
  final String? enrollmentId;

  const TrainingCourse({
    required this.id,
    required this.title,
    this.description,
    required this.category,
    required this.durationDays,
    this.isMandatory = false,
    this.isActive = true,
    this.isEnrolled = false,
    this.progressPercent = 0.0,
    this.enrollmentId,
  });
}

/// One employee's enrollment in a course, from
/// `GET /training/my-enrollments` (or `GET /training/enrollments` for HR).
/// The employee fields are only populated by the HR overview endpoint.
class TrainingEnrollment {
  final String id;
  final TrainingCourse course;
  final TrainingEnrollmentStatus status;
  final double progressPercent;
  final DateTime? completedAt;
  final String? employeeName;
  final String? employeeCode;
  final String? department;

  const TrainingEnrollment({
    required this.id,
    required this.course,
    required this.status,
    required this.progressPercent,
    this.completedAt,
    this.employeeName,
    this.employeeCode,
    this.department,
  });
}

/// A certificate is derived from a completed enrollment — it is never
/// stored as its own record.
class Certification {
  final String title;
  final DateTime dateEarned;

  const Certification({
    required this.title,
    required this.dateEarned,
  });
}
