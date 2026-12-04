import 'package:equatable/equatable.dart';
import 'package:hr_core/features/attendance/domain/entities/attendance_record.dart';
import 'package:hr_core/features/attendance/domain/entities/overtime_request.dart';
import 'package:hr_core/features/attendance/domain/entities/shift_info.dart';

sealed class AttendanceState extends Equatable {
  const AttendanceState();

  @override
  List<Object?> get props => [];
}

class AttendanceInitial extends AttendanceState {}

class AttendanceLoading extends AttendanceState {}

class AttendanceLoaded extends AttendanceState {
  final AttendanceRecord todayStatus;
  final List<AttendanceRecord> history;
  final ShiftInfo? shift;
  final List<OvertimeRequest> overtimeRequests;

  // P1 — Overtime form state
  final bool isSubmittingOvertime;

  /// True while the full clock-in sequence is in-flight
  /// (GPS → server preflight → biometric → POST /clock-in).
  /// Prevents double-tap through the entire sequence.
  final bool isCheckingIn;

  const AttendanceLoaded({
    required this.todayStatus,
    required this.history,
    this.shift,
    this.overtimeRequests = const [],
    this.isSubmittingOvertime = false,
    this.isCheckingIn = false,
  });

  AttendanceLoaded copyWith({
    AttendanceRecord? todayStatus,
    List<AttendanceRecord>? history,
    ShiftInfo? shift,
    List<OvertimeRequest>? overtimeRequests,
    bool? isSubmittingOvertime,
    bool? isCheckingIn,
  }) {
    return AttendanceLoaded(
      todayStatus: todayStatus ?? this.todayStatus,
      history: history ?? this.history,
      shift: shift ?? this.shift,
      overtimeRequests: overtimeRequests ?? this.overtimeRequests,
      isSubmittingOvertime: isSubmittingOvertime ?? this.isSubmittingOvertime,
      isCheckingIn: isCheckingIn ?? this.isCheckingIn,
    );
  }

  @override
  List<Object?> get props => [
        todayStatus,
        history,
        shift,
        overtimeRequests,
        isSubmittingOvertime,
        isCheckingIn,
      ];
}

class AttendanceError extends AttendanceState {
  final String message;

  const AttendanceError(this.message);

  @override
  List<Object?> get props => [message];
}
