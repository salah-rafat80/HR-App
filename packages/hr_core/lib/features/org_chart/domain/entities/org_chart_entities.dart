import 'package:equatable/equatable.dart';

class OrgNode extends Equatable {
  final String id;
  final String employeeName;
  final String? employeeCode;
  final String? role;
  final String title;
  final String department;
  final String? managerId; // null means top of the org

  const OrgNode({
    required this.id,
    required this.employeeName,
    this.employeeCode,
    this.role,
    required this.title,
    required this.department,
    this.managerId,
  });

  @override
  List<Object?> get props => [id, employeeName, employeeCode, role, title, department, managerId];
}
