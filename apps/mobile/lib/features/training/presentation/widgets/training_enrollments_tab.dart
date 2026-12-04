import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:hr_core/features/training/domain/entities/training_entities.dart';
import 'package:hr_app_demo/core/widgets/empty_state_widget.dart';
import 'package:hr_app_demo/core/theme/app_icons.dart';
import '../../../../core/theme/app_colors.dart';
import '../bloc/training_cubit.dart';
import '../bloc/training_state.dart';
import 'package:hr_app_demo/core/widgets/app_loader.dart';
import '../../../../core/widgets/app_card.dart';


class TrainingEnrollmentsTab extends StatelessWidget {
  const TrainingEnrollmentsTab({super.key});

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<TrainingCubit, TrainingState>(
      builder: (context, state) {
        if (state is! TrainingLoaded) return const AppLoader();
        if (state.myEnrollments.isEmpty) {
          return const EmptyStateWidget(
            icon: AppIcons.modules,
            message: 'no_data_found',
          );
        }
        return ListView.builder(
          padding: EdgeInsets.all(16.w),
          itemCount: state.myEnrollments.length,
          itemBuilder: (context, index) {
            return _EnrollmentCard(enrollment: state.myEnrollments[index]);
          },
        );
      },
    );
  }
}

/// One enrollment: course title, status chip, progress bar + slider,
/// and a Save button that persists progress through the cubit.
class _EnrollmentCard extends StatefulWidget {
  final TrainingEnrollment enrollment;

  const _EnrollmentCard({required this.enrollment});

  @override
  State<_EnrollmentCard> createState() => _EnrollmentCardState();
}

class _EnrollmentCardState extends State<_EnrollmentCard> {
  late double _progress;

  @override
  void initState() {
    super.initState();
    _progress = widget.enrollment.progressPercent;
  }

  @override
  void didUpdateWidget(covariant _EnrollmentCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.enrollment.progressPercent !=
        widget.enrollment.progressPercent) {
      _progress = widget.enrollment.progressPercent;
    }
  }

  @override
  Widget build(BuildContext context) {
    final enrollment = widget.enrollment;
    final course = enrollment.course;
    return BlocBuilder<TrainingCubit, TrainingState>(
      builder: (context, state) {
        final isLoaded = state is TrainingLoaded;
        final isUpdating = isLoaded && state.isUpdatingProgress;
        final progressError = isLoaded ? state.progressError : null;
        final hasChanges =
            (_progress - enrollment.progressPercent).abs() > 0.001;
        return AppCard(
          margin: EdgeInsets.only(bottom: 12.h),
          child: Padding(
            padding: EdgeInsets.all(16.w),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        course.title,
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 16.sp,
                        ),
                      ),
                    ),
                    _StatusChip(status: enrollment.status),
                  ],
                ),
                SizedBox(height: 12.h),
                LinearProgressIndicator(
                  value: _progress,
                  backgroundColor: AppColors.background,
                  color: AppColors.primary,
                  minHeight: 8.h,
                  borderRadius: BorderRadius.circular(4),
                ),
                SizedBox(height: 8.h),
                Text(
                  '${(_progress * 100).toInt()}%',
                  style: TextStyle(
                    fontSize: 12.sp,
                    fontWeight: FontWeight.bold,
                    color: AppColors.primary,
                  ),
                ),
                Slider(
                  value: _progress,
                  onChanged: isUpdating
                      ? null
                      : (value) => setState(() => _progress = value),
                ),
                if (progressError != null)
                  Padding(
                    padding: EdgeInsets.only(bottom: 8.h),
                    child: Text(
                      progressError.tr(),
                      style: TextStyle(
                        fontSize: 12.sp,
                        color: AppColors.error,
                      ),
                    ),
                  ),
                Align(
                  alignment: Alignment.centerRight,
                  child: ElevatedButton(
                    onPressed: hasChanges && !isUpdating
                        ? () => context.read<TrainingCubit>().updateProgress(
                              enrollment.id,
                              _progress,
                            )
                        : null,
                    child: isUpdating
                        ? const AppLoader(size: 24)
                        : Text('save_progress'.tr()),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

/// Localised status chip: enrolled / in progress / completed.
class _StatusChip extends StatelessWidget {
  final TrainingEnrollmentStatus status;

  const _StatusChip({required this.status});

  @override
  Widget build(BuildContext context) {
    final label = switch (status) {
      TrainingEnrollmentStatus.enrolled => 'status_enrolled'.tr(),
      TrainingEnrollmentStatus.inProgress => 'status_in_progress'.tr(),
      TrainingEnrollmentStatus.completed => 'status_completed'.tr(),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: AppColors.primary.withOpacity(0.12),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Text(
        label,
        style: TextStyle(fontSize: 12.sp, color: AppColors.primary),
      ),
    );
  }
}
