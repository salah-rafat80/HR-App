import 'package:hr_core/core/network/auth_interceptor.dart';
import 'package:get_it/get_it.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../theme/theme_cubit.dart';

// Import Data Sources from hr_core
import 'package:dio/dio.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;
import 'package:hr_core/features/leave/data/datasources/api_leave_repository_impl.dart';
import 'package:hr_core/features/attendance/data/datasources/api_attendance_repository_impl.dart';
import 'package:hr_core/features/attendance/domain/repositories/attendance_repository.dart';
import 'package:hr_core/features/kpi/data/datasources/api_kpi_repository_impl.dart';
import 'package:hr_core/features/appraisal/data/datasources/api_appraisal_repository_impl.dart';
import 'package:hr_core/features/appraisal/domain/repositories/appraisal_repository.dart';
import 'package:hr_core/features/leave/domain/repositories/leave_repository.dart';
import 'package:hr_core/features/kpi/domain/repositories/kpi_repository.dart';
import 'package:hr_core/features/admin/data/datasources/api_admin_payroll_repository_impl.dart';
import 'package:hr_core/features/admin/domain/repositories/admin_payroll_repository.dart';
import 'package:hr_core/features/admin/data/datasources/fake_recruitment_datasource.dart';
import 'package:hr_core/features/admin/data/datasources/fake_system_config_datasource.dart';
import 'package:hr_core/features/admin/data/datasources/api_system_config_datasource.dart';
import 'package:hr_core/features/admin/data/datasources/fake_offboarding_datasource.dart';
import 'package:hr_core/features/executive/data/datasources/fake_executive_datasource.dart';
import 'package:hr_core/features/engagement/data/datasources/fake_engagement_datasource.dart';
import 'package:hr_core/features/admin/data/datasources/fake_admin_payroll_datasource.dart';
import 'package:hr_core/features/admin/data/repositories/recruitment_repository_impl.dart';
import 'package:hr_core/features/admin/domain/repositories/recruitment_repository.dart';
import 'package:hr_core/features/admin/data/repositories/system_config_repository_impl.dart';
import 'package:hr_core/features/admin/domain/repositories/system_config_repository.dart';
import 'package:hr_core/features/admin/data/repositories/offboarding_repository_impl.dart';
import 'package:hr_core/features/admin/domain/repositories/offboarding_repository.dart';
import 'package:hr_core/features/executive/data/repositories/executive_repository_impl.dart';
import 'package:hr_core/features/executive/domain/repositories/executive_repository.dart';
import 'package:hr_core/features/engagement/data/repositories/engagement_repository_impl.dart';
import 'package:hr_core/features/engagement/domain/repositories/engagement_repository.dart';
import 'package:hr_core/features/communication/domain/repositories/announcement_repository.dart';
import 'package:hr_core/features/communication/data/datasources/announcement_datasource.dart';
import 'package:hr_core/features/communication/data/datasources/api_announcement_datasource.dart';
import 'package:hr_core/features/communication/data/datasources/fake_communication_datasource.dart';
import 'package:hr_core/features/communication/data/repositories/announcement_repository_impl.dart';
import 'package:hr_core/features/communication/domain/repositories/communication_repository.dart';
import 'package:hr_core/features/communication/data/datasources/communication_datasource.dart';
import 'package:hr_core/features/communication/data/repositories/communication_repository_impl.dart';
import 'package:hr_core/features/admin/domain/repositories/hr_report_repository.dart';
import 'package:hr_core/features/admin/data/repositories/hr_report_repository_impl.dart';

import 'package:hr_core/features/org_chart/data/datasources/api_org_chart_datasource.dart';
import 'package:hr_core/features/org_chart/data/datasources/org_chart_datasource.dart';
import 'package:hr_core/features/org_chart/data/repositories/org_chart_repository_impl.dart';
import 'package:hr_core/features/org_chart/domain/repositories/org_chart_repository.dart';

import 'package:hr_core/core/services/token_storage.dart';
import '../bloc/session_cubit.dart';
import '../utils/crash_reporter.dart';

final getIt = GetIt.instance;

Future<void> initDI({String? overrideBaseUrl}) async {
  // Utils
  getIt.registerLazySingleton<CrashReporter>(() => ConsoleCrashReporter());

  // Core
  final sharedPreferences = await SharedPreferences.getInstance();
  getIt.registerLazySingleton<SharedPreferences>(() => sharedPreferences);
  getIt.registerLazySingleton<TokenStorage>(() => SecureTokenStorage());
  getIt.registerLazySingleton(() => SessionCubit());
  getIt.registerLazySingleton(() => ThemeCubit());

  // API Client Setup
  final String rawEnv = const String.fromEnvironment('API_BASE_URL');
  final String baseUrl = (overrideBaseUrl ?? rawEnv).trim();
  if (baseUrl.isEmpty) {
    throw StateError(
      'CRITICAL CONFIGURATION ERROR: API_BASE_URL is missing or blank.\n'
      'You must supply --dart-define=API_BASE_URL=<url> when running the web application.\n'
      'Examples:\n'
      '  - Local backend: --dart-define=API_BASE_URL=http://localhost:3000\n'
      '  - Production Server: --dart-define=API_BASE_URL=https://api.yourdomain.com',
    );
  }

  final dio = Dio(BaseOptions(baseUrl: baseUrl));

  dio.interceptors.add(SingleFlightAuthInterceptor(
    dio: dio,
    tokenStorage: getIt<TokenStorage>(),
    onUnauthenticated: () async {
      getIt<SessionCubit>().logout();
    },
  ));

  getIt.registerLazySingleton<Dio>(() => dio);

  final socket = io.io(
    baseUrl,
    io.OptionBuilder()
        .setTransports(['websocket', 'polling'])
        .disableAutoConnect()
        .disableReconnection()
        .build(),
  );
  socket.onConnectError((_) {});
  socket.onError((_) {});
  getIt.registerLazySingleton<io.Socket>(() => socket);


  // Data Sources (Singletons for state sync within web app)
  getIt.registerLazySingleton(() => FakeRecruitmentDataSource());
  getIt.registerLazySingleton(() => FakeAdminPayrollDataSource());
  getIt.registerLazySingleton(() => FakeSystemConfigDataSource());
  getIt.registerLazySingleton(() => ApiSystemConfigDataSource(dio: getIt<Dio>()));
  getIt.registerLazySingleton(() => FakeOffboardingDataSource());
  getIt.registerLazySingleton(() => FakeExecutiveDataSource());
  getIt.registerLazySingleton(() => FakeEngagementDataSource());

  // Announcements
  getIt.registerLazySingleton<AnnouncementDataSource>(
    () => ApiAnnouncementDataSource(dio: getIt<Dio>()),
  );

  getIt.registerLazySingleton<AnnouncementRepository>(
    () => AnnouncementRepositoryImpl(dataSource: getIt<AnnouncementDataSource>()),
  );

  getIt.registerLazySingleton<CommunicationDataSource>(
    () => FakeCommunicationDataSource(),
  );

  getIt.registerLazySingleton<CommunicationRepository>(
    () => CommunicationRepositoryImpl(getIt<CommunicationDataSource>()),
  );

  // Repositories
  getIt.registerLazySingleton<LeaveRepository>(() => ApiLeaveRepositoryImpl(dio: getIt<Dio>()));
  getIt.registerLazySingleton<AttendanceRepository>(() => ApiAttendanceRepositoryImpl(dio: getIt<Dio>()));
  getIt.registerLazySingleton<KpiRepository>(() => ApiKpiRepositoryImpl(dio: getIt<Dio>()));
  getIt.registerLazySingleton<AppraisalRepository>(() => ApiAppraisalRepositoryImpl(dio: getIt<Dio>()));
  getIt.registerLazySingleton<AdminPayrollRepository>(() => ApiAdminPayrollRepositoryImpl(dio: getIt<Dio>()));
  getIt.registerLazySingleton<RecruitmentRepository>(() => RecruitmentRepositoryImpl(getIt<FakeRecruitmentDataSource>()));
  getIt.registerLazySingleton<SystemConfigRepository>(() => SystemConfigRepositoryImpl(getIt<FakeSystemConfigDataSource>(), getIt<ApiSystemConfigDataSource>()));
  getIt.registerLazySingleton<OffboardingRepository>(() => OffboardingRepositoryImpl(getIt<FakeOffboardingDataSource>()));
  getIt.registerLazySingleton<EngagementRepository>(() => EngagementRepositoryImpl(getIt<FakeEngagementDataSource>()));
  getIt.registerLazySingleton<HrReportRepository>(() => ApiHrReportRepositoryImpl(getIt<Dio>()));

  // Org Chart — real API (no fake fallback)
  getIt.registerLazySingleton<OrgChartDataSource>(
      () => ApiOrgChartDataSource(dio: getIt<Dio>()));
  getIt.registerLazySingleton<OrgChartRepository>(
      () => OrgChartRepositoryImpl(getIt<OrgChartDataSource>()));
  
  // Executive Repo requires multiple data sources
  getIt.registerLazySingleton<ExecutiveRepository>(() => ExecutiveRepositoryImpl(
        getIt<FakeExecutiveDataSource>(),
        getIt<RecruitmentRepository>(),
        getIt<AdminPayrollRepository>(),
        getIt<EngagementRepository>(),
      ));
}
