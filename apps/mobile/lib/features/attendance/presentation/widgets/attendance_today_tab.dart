import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import '../widgets/attendance_clock_card.dart';

class AttendanceTodayTab extends StatelessWidget {
  const AttendanceTodayTab({super.key});

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: EdgeInsets.all(16.w),
      child: Column(
        children: [
          // P0-6 (2026-12-04): Break card removed — backend deleted the
          // break endpoints (non-persisting stubs). Clock card only.
          const AttendanceClockCard(),
        ],
      ),
    );
  }
}
