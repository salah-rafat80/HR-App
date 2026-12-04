import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:hr_core/core/enums/role_enums.dart';
import 'package:hr_core/features/training/domain/entities/training_entities.dart';
import 'package:hr_core/features/training/domain/errors/training_exception.dart';
import 'package:hr_core/features/training/domain/repositories/training_repository.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;
import '../../../../core/bloc/session_cubit.dart';
import '../../../../core/bloc/web_cubits.dart';
import '../../../../core/di/injection.dart';
import '../bloc/training_cubit.dart';

/// Web Training — renders the real `/training/*` endpoints.
///
/// Tabs: Courses (everyone), My Enrollments (everyone), All Enrollments
/// (everyone except employees — the backend rejects employees there), and
/// Create Course (hrAdmin / superAdmin only). States: loading spinner,
/// error with retry, empty states, and the real data. Nothing on this
/// screen is hardcoded: categories, durations and mandatory flags all come
/// from the API.
class TrainingScreen extends StatelessWidget {
  const TrainingScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final role = context.read<SessionCubit>().state.role ?? UserRole.employee;
    final canManage =
        role == UserRole.hrAdmin || role == UserRole.superAdmin;
    final canViewAll = role != UserRole.employee;
    return BlocProvider(
      create: (_) => TrainingCubit(
        getIt<TrainingRepository>(),
        getIt<io.Socket>(),
        canManageCourses: canManage,
        canViewAllEnrollments: canViewAll,
      ),
      child: _TrainingView(
        canManageCourses: canManage,
        canViewAllEnrollments: canViewAll,
      ),
    );
  }
}

class _TrainingView extends StatelessWidget {
  final bool canManageCourses;
  final bool canViewAllEnrollments;

  const _TrainingView({
    required this.canManageCourses,
    required this.canViewAllEnrollments,
  });

  @override
  Widget build(BuildContext context) {
    final tabs = <Tab>[
      const Tab(text: 'Courses'),
      const Tab(text: 'My Enrollments'),
      if (canViewAllEnrollments) const Tab(text: 'All Enrollments'),
      if (canManageCourses) const Tab(text: 'Create Course'),
    ];
    return DefaultTabController(
      length: tabs.length,
      child: Scaffold(
        body: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Training & Development',
                style: Theme.of(context).textTheme.displaySmall,
              ),
              const SizedBox(height: 16),
              TabBar(
                isScrollable: true,
                tabAlignment: TabAlignment.start,
                tabs: tabs,
              ),
              const SizedBox(height: 24),
              SizedBox(
                height: 640,
                child: TabBarView(
                  children: [
                    _CoursesTab(onEnroll: (id) => _run(
                          context,
                          () => context.read<TrainingCubit>().enroll(id),
                        )),
                    _MyEnrollmentsTab(onSave: (id, percent) => _run(
                          context,
                          () => context
                              .read<TrainingCubit>()
                              .updateProgress(id, percent),
                        )),
                    if (canViewAllEnrollments) const _AllEnrollmentsTab(),
                    if (canManageCourses) const _CreateCourseTab(),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _run(
    BuildContext context,
    Future<void> Function() action,
  ) async {
    try {
      await action();
    } on TrainingException catch (e) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(_friendlyMessage(e.code))),
      );
    } catch (_) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Something went wrong. Please try again.')),
      );
    }
  }

  String _friendlyMessage(String code) {
    switch (code) {
      case 'network_error':
        return 'No internet connection. Check your connection and try again.';
      case 'unauthorized':
        return 'Your session expired. Please log in again.';
      case 'forbidden':
        return 'You do not have permission to do that.';
      case 'not_found':
        return 'This course no longer exists.';
      case 'already_enrolled':
        return 'You are already enrolled in this course.';
      default:
        return 'Could not complete the request. Please try again.';
    }
  }
}

class _CoursesTab extends StatelessWidget {
  final Future<void> Function(String courseId) onEnroll;

  const _CoursesTab({required this.onEnroll});

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<TrainingCubit, WebState<TrainingWebData>>(
      builder: (ctx, state) {
        if (state is WebLoading || state is WebInitial) {
          return const Center(child: CircularProgressIndicator());
        }
        if (state is WebError<TrainingWebData>) {
          return _ErrorView(
            message: state.message,
            onRetry: () => ctx.read<TrainingCubit>().load(),
          );
        }
        final courses = (state as WebSuccess<TrainingWebData>).data.courses;
        if (courses.isEmpty) {
          return const Center(
            child: Text('No courses yet. HR admins can create one.'),
          );
        }
        return ListView.builder(
          itemCount: courses.length,
          itemBuilder: (context, index) {
            final course = courses[index];
            return Card(
              margin: const EdgeInsets.only(bottom: 12),
              child: ListTile(
                title: Row(
                  children: [
                    Expanded(
                      child: Text(
                        course.title,
                        style: const TextStyle(fontWeight: FontWeight.bold),
                      ),
                    ),
                    if (course.isMandatory)
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(
                          color: Colors.red,
                          borderRadius: BorderRadius.circular(4),
                        ),
                        child: const Text(
                          'Mandatory',
                          style: TextStyle(
                              color: Colors.white,
                              fontSize: 10,
                              fontWeight: FontWeight.bold),
                        ),
                      ),
                  ],
                ),
                subtitle: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (course.description != null &&
                        course.description!.trim().isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(course.description!),
                      ),
                    const SizedBox(height: 4),
                    Text(
                      '${_categoryLabel(course.category)} • ${course.durationDays} days'
                      '${course.isEnrolled ? ' • ${(course.progressPercent * 100).toInt()}% complete' : ''}',
                    ),
                  ],
                ),
                trailing: ElevatedButton(
                  onPressed: course.isEnrolled
                      ? null
                      : () => onEnroll(course.id),
                  child:
                      Text(course.isEnrolled ? 'Enrolled' : 'Enroll'),
                ),
              ),
            );
          },
        );
      },
    );
  }
}

class _MyEnrollmentsTab extends StatelessWidget {
  final Future<void> Function(String enrollmentId, double percent) onSave;

  const _MyEnrollmentsTab({required this.onSave});

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<TrainingCubit, WebState<TrainingWebData>>(
      builder: (ctx, state) {
        if (state is WebLoading || state is WebInitial) {
          return const Center(child: CircularProgressIndicator());
        }
        if (state is WebError<TrainingWebData>) {
          return _ErrorView(
            message: state.message,
            onRetry: () => ctx.read<TrainingCubit>().load(),
          );
        }
        final enrollments =
            (state as WebSuccess<TrainingWebData>).data.myEnrollments;
        if (enrollments.isEmpty) {
          return const Center(
            child: Text('No enrollments yet. Enroll in a course first.'),
          );
        }
        return ListView.builder(
          itemCount: enrollments.length,
          itemBuilder: (context, index) {
            return _WebEnrollmentCard(
              enrollment: enrollments[index],
              onSave: onSave,
            );
          },
        );
      },
    );
  }
}

/// One enrollment with a real progress control: moving the slider and
/// tapping Save calls `PATCH /training/enrollments/:id/progress`.
class _WebEnrollmentCard extends StatefulWidget {
  final TrainingEnrollment enrollment;
  final Future<void> Function(String enrollmentId, double percent) onSave;

  const _WebEnrollmentCard({required this.enrollment, required this.onSave});

  @override
  State<_WebEnrollmentCard> createState() => _WebEnrollmentCardState();
}

class _WebEnrollmentCardState extends State<_WebEnrollmentCard> {
  late double _sliderValue;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _sliderValue = widget.enrollment.progressPercent;
  }

  @override
  void didUpdateWidget(covariant _WebEnrollmentCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.enrollment.progressPercent !=
        widget.enrollment.progressPercent) {
      _sliderValue = widget.enrollment.progressPercent;
    }
  }

  @override
  Widget build(BuildContext context) {
    final enrollment = widget.enrollment;
    final isCompleted =
        enrollment.status == TrainingEnrollmentStatus.completed;
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    enrollment.course.title,
                    style: const TextStyle(fontWeight: FontWeight.bold),
                  ),
                ),
                _statusChip(enrollment.status),
              ],
            ),
            const SizedBox(height: 12),
            LinearProgressIndicator(
              value: enrollment.progressPercent,
              minHeight: 8,
              borderRadius: BorderRadius.circular(4),
            ),
            const SizedBox(height: 8),
            Text(
              '${(enrollment.progressPercent * 100).toInt()}%',
              style: const TextStyle(fontWeight: FontWeight.bold),
            ),
            if (!isCompleted) ...[
              Slider(
                value: _sliderValue,
                onChanged: _saving
                    ? null
                    : (v) => setState(() => _sliderValue = v),
                divisions: 20,
                label: '${(_sliderValue * 100).toInt()}%',
              ),
              Align(
                alignment: Alignment.centerRight,
                child: ElevatedButton(
                  onPressed: _saving ||
                          _sliderValue == enrollment.progressPercent
                      ? null
                      : () async {
                          setState(() => _saving = true);
                          try {
                            await widget.onSave(
                                enrollment.id, _sliderValue);
                          } finally {
                            if (mounted) setState(() => _saving = false);
                          }
                        },
                  child: _saving
                      ? const SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('Save progress'),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _statusChip(TrainingEnrollmentStatus status) {
    final String label;
    final Color color;
    switch (status) {
      case TrainingEnrollmentStatus.enrolled:
        label = 'Enrolled';
        color = Colors.grey;
        break;
      case TrainingEnrollmentStatus.inProgress:
        label = 'In progress';
        color = Theme.of(context).colorScheme.primary;
        break;
      case TrainingEnrollmentStatus.completed:
        label = 'Completed';
        color = Colors.green;
        break;
    }
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.1),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: color),
      ),
      child: Text(
        label,
        style: TextStyle(
            color: color, fontSize: 11, fontWeight: FontWeight.bold),
      ),
    );
  }
}

class _AllEnrollmentsTab extends StatelessWidget {
  const _AllEnrollmentsTab();

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<TrainingCubit, WebState<TrainingWebData>>(
      builder: (ctx, state) {
        if (state is WebLoading || state is WebInitial) {
          return const Center(child: CircularProgressIndicator());
        }
        if (state is WebError<TrainingWebData>) {
          return _ErrorView(
            message: state.message,
            onRetry: () => ctx.read<TrainingCubit>().load(),
          );
        }
        final enrollments =
            (state as WebSuccess<TrainingWebData>).data.allEnrollments;
        if (enrollments.isEmpty) {
          return const Center(child: Text('No enrollments yet.'));
        }
        return ListView.builder(
          itemCount: enrollments.length,
          itemBuilder: (context, index) {
            final e = enrollments[index];
            return Card(
              margin: const EdgeInsets.only(bottom: 12),
              child: ListTile(
                title: Text(e.course.title,
                    style: const TextStyle(fontWeight: FontWeight.bold)),
                subtitle: Text(
                  '${e.employeeName ?? 'Unknown employee'}'
                  '${e.department != null ? ' • ${e.department}' : ''}'
                  ' • ${_statusLabel(e.status)}',
                ),
                trailing: SizedBox(
                  width: 120,
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      LinearProgressIndicator(
                        value: e.progressPercent,
                        minHeight: 8,
                        borderRadius: BorderRadius.circular(4),
                      ),
                      const SizedBox(height: 4),
                      Text('${(e.progressPercent * 100).toInt()}%'),
                    ],
                  ),
                ),
              ),
            );
          },
        );
      },
    );
  }
}

class _CreateCourseTab extends StatefulWidget {
  const _CreateCourseTab();

  @override
  State<_CreateCourseTab> createState() => _CreateCourseTabState();
}

class _CreateCourseTabState extends State<_CreateCourseTab> {
  final _titleController = TextEditingController();
  final _descriptionController = TextEditingController();
  final _durationController = TextEditingController(text: '7');
  TrainingCategory _category = TrainingCategory.technical;
  bool _isMandatory = false;
  bool _submitting = false;

  @override
  void dispose() {
    _titleController.dispose();
    _descriptionController.dispose();
    _durationController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Create a course',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _titleController,
                decoration: const InputDecoration(
                  labelText: 'Title',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _descriptionController,
                decoration: const InputDecoration(
                  labelText: 'Description (optional)',
                  border: OutlineInputBorder(),
                ),
                maxLines: 3,
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<TrainingCategory>(
                value: _category,
                decoration: const InputDecoration(
                  labelText: 'Category',
                  border: OutlineInputBorder(),
                ),
                items: TrainingCategory.values
                    .map((c) => DropdownMenuItem(
                          value: c,
                          child: Text(_categoryLabel(c)),
                        ))
                    .toList(),
                onChanged: (v) {
                  if (v != null) setState(() => _category = v);
                },
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _durationController,
                decoration: const InputDecoration(
                  labelText: 'Duration (days)',
                  border: OutlineInputBorder(),
                ),
                keyboardType: TextInputType.number,
              ),
              const SizedBox(height: 12),
              CheckboxListTile(
                value: _isMandatory,
                onChanged: (v) => setState(() => _isMandatory = v ?? false),
                title: const Text('Mandatory for all employees'),
                controlAffinity: ListTileControlAffinity.leading,
                contentPadding: EdgeInsets.zero,
              ),
              const SizedBox(height: 16),
              ElevatedButton(
                onPressed: _submitting ? null : _submit,
                child: _submitting
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Text('Create course'),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _submit() async {
    final title = _titleController.text.trim();
    final durationDays = int.tryParse(_durationController.text.trim());
    if (title.isEmpty) {
      _show('Title is required.');
      return;
    }
    if (durationDays == null || durationDays < 1 || durationDays > 365) {
      _show('Duration must be a number of days between 1 and 365.');
      return;
    }
    setState(() => _submitting = true);
    try {
      await context.read<TrainingCubit>().createCourse(
            title: title,
            description: _descriptionController.text.trim().isEmpty
                ? null
                : _descriptionController.text.trim(),
            category: _category,
            durationDays: durationDays,
            isMandatory: _isMandatory,
          );
      if (!mounted) return;
      _titleController.clear();
      _descriptionController.clear();
      _durationController.text = '7';
      setState(() => _isMandatory = false);
      _show('Course created.');
    } on TrainingException catch (e) {
      _show(_friendlyMessage(e.code));
    } catch (_) {
      _show('Something went wrong. Please try again.');
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  void _show(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(message)));
  }

  String _friendlyMessage(String code) {
    switch (code) {
      case 'network_error':
        return 'No internet connection. Check your connection and try again.';
      case 'unauthorized':
        return 'Your session expired. Please log in again.';
      case 'forbidden':
        return 'You do not have permission to do that.';
      case 'bad_request':
        return 'Please check the course details and try again.';
      default:
        return 'Could not create the course. Please try again.';
    }
  }
}

class _ErrorView extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const _ErrorView({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            message,
            style: const TextStyle(color: Colors.red),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 12),
          ElevatedButton(onPressed: onRetry, child: const Text('Retry')),
        ],
      ),
    );
  }
}

String _categoryLabel(TrainingCategory category) {
  switch (category) {
    case TrainingCategory.technical:
      return 'Technical';
    case TrainingCategory.softSkills:
      return 'Soft Skills';
    case TrainingCategory.compliance:
      return 'Compliance';
    case TrainingCategory.leadership:
      return 'Leadership';
  }
}

String _statusLabel(TrainingEnrollmentStatus status) {
  switch (status) {
    case TrainingEnrollmentStatus.enrolled:
      return 'Enrolled';
    case TrainingEnrollmentStatus.inProgress:
      return 'In progress';
    case TrainingEnrollmentStatus.completed:
      return 'Completed';
  }
}
