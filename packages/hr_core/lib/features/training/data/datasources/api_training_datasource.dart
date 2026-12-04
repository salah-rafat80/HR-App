import 'package:dio/dio.dart';
import '../../domain/entities/training_entities.dart';
import '../../domain/errors/training_exception.dart';
import 'training_datasource.dart';

/// Real Training datasource: `/training/*`.
///
/// Mirrors [ApiAnnouncementDataSource]: the backend contract is parsed
/// strictly — anything that does not match is a [TrainingException] with
/// code `malformed_contract`, never a silent empty list and never hardcoded
/// fallback data. The backend stores progress as an int 0–100; this layer
/// converts it to the 0–1 `progressPercent` the entities use.
class ApiTrainingDataSource implements TrainingDataSource {
  final Dio dio;

  ApiTrainingDataSource({required this.dio});

  @override
  Future<List<TrainingCourse>> getAllCourses() async {
    try {
      final response = await dio.get('/training/courses');
      if (response.data is! List) {
        throw const TrainingException(
            'malformed_contract', 'error_invalid_response');
      }
      return (response.data as List)
          .map((json) => _parseCourseOrThrow(json))
          .toList();
    } on DioException catch (e) {
      throw _mapDioException(e);
    } catch (e) {
      if (e is TrainingException) rethrow;
      throw const TrainingException('server_error', 'error_server');
    }
  }

  @override
  Future<List<TrainingEnrollment>> getMyEnrollments() async {
    try {
      final response = await dio.get('/training/my-enrollments');
      if (response.data is! List) {
        throw const TrainingException(
            'malformed_contract', 'error_invalid_response');
      }
      return (response.data as List)
          .map((json) => _parseEnrollmentOrThrow(json))
          .toList();
    } on DioException catch (e) {
      throw _mapDioException(e);
    } catch (e) {
      if (e is TrainingException) rethrow;
      throw const TrainingException('server_error', 'error_server');
    }
  }

  @override
  Future<void> enroll(String courseId) async {
    try {
      await dio.post('/training/courses/$courseId/enroll');
    } on DioException catch (e) {
      throw _mapDioException(e);
    } catch (e) {
      if (e is TrainingException) rethrow;
      throw const TrainingException('server_error', 'error_server');
    }
  }

  @override
  Future<void> updateProgress(String enrollmentId, double percent) async {
    try {
      await dio.patch(
        '/training/enrollments/$enrollmentId/progress',
        data: {'progress': (percent.clamp(0.0, 1.0) * 100).round()},
      );
    } on DioException catch (e) {
      throw _mapDioException(e);
    } catch (e) {
      if (e is TrainingException) rethrow;
      throw const TrainingException('server_error', 'error_server');
    }
  }

  @override
  Future<List<Certification>> getCertifications() async {
    try {
      final response = await dio.get('/training/my-certifications');
      if (response.data is! List) {
        throw const TrainingException(
            'malformed_contract', 'error_invalid_response');
      }
      return (response.data as List)
          .map((json) => _parseCertificationOrThrow(json))
          .toList();
    } on DioException catch (e) {
      throw _mapDioException(e);
    } catch (e) {
      if (e is TrainingException) rethrow;
      throw const TrainingException('server_error', 'error_server');
    }
  }

  @override
  Future<TrainingCourse> createCourse({
    required String title,
    String? description,
    required TrainingCategory category,
    required int durationDays,
    bool isMandatory = false,
  }) async {
    try {
      final response = await dio.post('/training/courses', data: {
        'title': title,
        if (description != null && description.trim().isNotEmpty)
          'description': description,
        'category': category.name,
        'durationDays': durationDays,
        'isMandatory': isMandatory,
      });
      final json = response.data;
      if (json is! Map<String, dynamic>) {
        throw const TrainingException(
            'malformed_contract', 'error_invalid_response');
      }
      return _parseCourseOrThrow(json);
    } on DioException catch (e) {
      throw _mapDioException(e);
    } catch (e) {
      if (e is TrainingException) rethrow;
      throw const TrainingException('server_error', 'error_server');
    }
  }

  @override
  Future<List<TrainingEnrollment>> getAllEnrollments() async {
    try {
      final response = await dio.get('/training/enrollments');
      if (response.data is! List) {
        throw const TrainingException(
            'malformed_contract', 'error_invalid_response');
      }
      return (response.data as List)
          .map((json) => _parseEnrollmentOrThrow(json))
          .toList();
    } on DioException catch (e) {
      throw _mapDioException(e);
    } catch (e) {
      if (e is TrainingException) rethrow;
      throw const TrainingException('server_error', 'error_server');
    }
  }

  TrainingCourse _parseCourseOrThrow(dynamic json) {
    try {
      if (json is! Map<String, dynamic>) {
        throw const TrainingException(
            'malformed_contract', 'error_invalid_response');
      }
      final id = json['id'];
      final title = json['title'];
      final category = json['category'];
      final durationDays = json['durationDays'];
      if (id is! String ||
          id.trim().isEmpty ||
          title is! String ||
          title.trim().isEmpty ||
          category is! String ||
          durationDays is! int) {
        throw const TrainingException(
            'malformed_contract', 'error_invalid_response');
      }
      final parsedCategory = TrainingCategory.values.where(
        (c) => c.name == category,
      );
      if (parsedCategory.isEmpty) {
        throw const TrainingException(
            'malformed_contract', 'error_invalid_response');
      }
      final description = json['description'];
      final isMandatory = json['isMandatory'];
      final isActive = json['isActive'];
      final isEnrolled = json['isEnrolled'];
      final progress = json['progress'];
      final enrollmentId = json['enrollmentId'];
      for (final field in [description, enrollmentId]) {
        if (field != null && field is! String) {
          throw const TrainingException(
              'malformed_contract', 'error_invalid_response');
        }
      }
      for (final field in [isMandatory, isActive, isEnrolled]) {
        if (field != null && field is! bool) {
          throw const TrainingException(
              'malformed_contract', 'error_invalid_response');
        }
      }
      if (progress != null && progress is! int) {
        throw const TrainingException(
            'malformed_contract', 'error_invalid_response');
      }
      return TrainingCourse(
        id: id,
        title: title,
        description: description as String?,
        category: parsedCategory.first,
        durationDays: durationDays,
        isMandatory: (isMandatory as bool?) ?? false,
        isActive: (isActive as bool?) ?? true,
        isEnrolled: (isEnrolled as bool?) ?? false,
        progressPercent: ((progress as int?) ?? 0) / 100,
        enrollmentId: enrollmentId as String?,
      );
    } catch (e) {
      if (e is TrainingException) rethrow;
      throw const TrainingException(
          'malformed_contract', 'error_invalid_response');
    }
  }

  TrainingEnrollment _parseEnrollmentOrThrow(dynamic json) {
    try {
      if (json is! Map<String, dynamic>) {
        throw const TrainingException(
            'malformed_contract', 'error_invalid_response');
      }
      final id = json['id'];
      final status = json['status'];
      final progress = json['progress'];
      final courseJson = json['course'];
      if (id is! String ||
          id.trim().isEmpty ||
          status is! String ||
          progress is! int ||
          courseJson == null) {
        throw const TrainingException(
            'malformed_contract', 'error_invalid_response');
      }
      final parsedStatus = switch (status) {
        'enrolled' => TrainingEnrollmentStatus.enrolled,
        'in_progress' => TrainingEnrollmentStatus.inProgress,
        'completed' => TrainingEnrollmentStatus.completed,
        _ => throw const TrainingException(
            'malformed_contract', 'error_invalid_response'),
      };
      final completedAt = json['completedAt'];
      if (completedAt != null && completedAt is! String) {
        throw const TrainingException(
            'malformed_contract', 'error_invalid_response');
      }
      final user = json['user'];
      String? employeeName;
      String? employeeCode;
      String? department;
      if (user != null) {
        if (user is! Map<String, dynamic>) {
          throw const TrainingException(
              'malformed_contract', 'error_invalid_response');
        }
        final name = user['name'];
        final code = user['employeeCode'];
        final dept = user['department'];
        for (final field in [name, code, dept]) {
          if (field != null && field is! String) {
            throw const TrainingException(
                'malformed_contract', 'error_invalid_response');
          }
        }
        employeeName = name as String?;
        employeeCode = code as String?;
        department = dept as String?;
      }
      return TrainingEnrollment(
        id: id,
        course: _parseCourseOrThrow(courseJson),
        status: parsedStatus,
        progressPercent: progress / 100,
        completedAt:
            completedAt == null ? null : DateTime.parse(completedAt as String),
        employeeName: employeeName,
        employeeCode: employeeCode,
        department: department,
      );
    } catch (e) {
      if (e is TrainingException) rethrow;
      throw const TrainingException(
          'malformed_contract', 'error_invalid_response');
    }
  }

  Certification _parseCertificationOrThrow(dynamic json) {
    try {
      if (json is! Map<String, dynamic>) {
        throw const TrainingException(
            'malformed_contract', 'error_invalid_response');
      }
      final title = json['title'];
      final dateEarned = json['dateEarned'];
      if (title is! String ||
          title.trim().isEmpty ||
          dateEarned is! String ||
          dateEarned.trim().isEmpty) {
        throw const TrainingException(
            'malformed_contract', 'error_invalid_response');
      }
      return Certification(
        title: title,
        dateEarned: DateTime.parse(dateEarned),
      );
    } catch (e) {
      if (e is TrainingException) rethrow;
      throw const TrainingException(
          'malformed_contract', 'error_invalid_response');
    }
  }

  TrainingException _mapDioException(DioException e) {
    if (e.type == DioExceptionType.connectionTimeout ||
        e.type == DioExceptionType.receiveTimeout ||
        e.type == DioExceptionType.sendTimeout ||
        e.type == DioExceptionType.connectionError) {
      return const TrainingException('network_error', 'error_network');
    }

    final statusCode = e.response?.statusCode;
    if (statusCode == 400) {
      return const TrainingException('bad_request', 'error_bad_request');
    }
    if (statusCode == 401) {
      return const TrainingException('unauthorized', 'error_unauthorized');
    }
    if (statusCode == 403) {
      return const TrainingException('forbidden', 'error_forbidden');
    }
    if (statusCode == 404) {
      return const TrainingException('not_found', 'error_not_found');
    }
    if (statusCode == 409) {
      return const TrainingException(
          'already_enrolled', 'error_already_enrolled');
    }

    return const TrainingException('server_error', 'error_server');
  }
}
