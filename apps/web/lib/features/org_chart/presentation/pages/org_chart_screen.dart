import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:hr_core/features/org_chart/domain/entities/org_chart_entities.dart';
import 'package:hr_core/features/org_chart/domain/repositories/org_chart_repository.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;
import '../../../../core/bloc/web_cubits.dart';
import '../../../../core/di/injection.dart';
import '../bloc/org_chart_cubit.dart';

/// Web Organization Chart — renders the real `GET /org-chart` tree.
///
/// States: loading spinner, error with retry, empty state when the chart
/// has no nodes, and the tree itself (every root, each expandable).
/// The department filter is built from the loaded data, never hardcoded.
class OrgChartScreen extends StatelessWidget {
  const OrgChartScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return BlocProvider(
      create: (_) => OrgChartCubit(
        getIt<OrgChartRepository>(),
        getIt<io.Socket>(),
      ),
      child: const _OrgChartView(),
    );
  }
}

class _OrgChartView extends StatefulWidget {
  const _OrgChartView();

  @override
  State<_OrgChartView> createState() => _OrgChartViewState();
}

class _OrgChartViewState extends State<_OrgChartView> {
  String _selectedDept = 'All';

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Text(
                  'Organization Chart',
                  style: Theme.of(context).textTheme.displaySmall,
                ),
                const Spacer(),
                BlocBuilder<OrgChartCubit, WebState<List<OrgNode>>>(
                  builder: (ctx, state) {
                    final depts = <String>{'All'};
                    if (state is WebSuccess<List<OrgNode>>) {
                      for (final node in state.data) {
                        if (node.department.trim().isNotEmpty) {
                          depts.add(node.department);
                        }
                      }
                    }
                    return DropdownButton<String>(
                      value: depts.contains(_selectedDept)
                          ? _selectedDept
                          : 'All',
                      underline: const SizedBox.shrink(),
                      borderRadius: BorderRadius.circular(12),
                      items: depts
                          .map((d) =>
                              DropdownMenuItem(value: d, child: Text(d)))
                          .toList(),
                      onChanged: (v) =>
                          setState(() => _selectedDept = v ?? 'All'),
                    );
                  },
                ),
              ],
            ),
            const SizedBox(height: 24),
            Container(
              width: double.infinity,
              decoration: BoxDecoration(
                color: Theme.of(context).cardColor,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(
                  color: Theme.of(context)
                      .colorScheme
                      .outlineVariant
                      .withValues(alpha: 0.5),
                ),
                boxShadow: [
                  BoxShadow(
                    color: Theme.of(context)
                        .colorScheme
                        .primary
                        .withValues(alpha: 0.04),
                    blurRadius: 16,
                    offset: const Offset(0, 6),
                  ),
                ],
              ),
              child: BlocBuilder<OrgChartCubit, WebState<List<OrgNode>>>(
                builder: (ctx, state) {
                  if (state is WebLoading || state is WebInitial) {
                    return const Padding(
                      padding: EdgeInsets.all(48),
                      child: Center(child: CircularProgressIndicator()),
                    );
                  }
                  if (state is WebError<List<OrgNode>>) {
                    return Padding(
                      padding: const EdgeInsets.all(32),
                      child: Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              state.message,
                              style: const TextStyle(color: Colors.red),
                              textAlign: TextAlign.center,
                            ),
                            const SizedBox(height: 12),
                            ElevatedButton(
                              onPressed: () =>
                                  ctx.read<OrgChartCubit>().load(),
                              child: const Text('Retry'),
                            ),
                          ],
                        ),
                      ),
                    );
                  }
                  if (state is WebSuccess<List<OrgNode>>) {
                    final nodes = _selectedDept == 'All'
                        ? state.data
                        : _filterByDepartment(state.data, _selectedDept);
                    if (nodes.isEmpty) {
                      return const Padding(
                        padding: EdgeInsets.all(48),
                        child: Center(
                          child: Text('No organizational data found.'),
                        ),
                      );
                    }
                    final childrenMap = _buildChildrenMap(nodes);
                    final roots = _findRoots(nodes);
                    return Padding(
                      padding: const EdgeInsets.all(8),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: roots
                            .map((r) => _buildTreeView(r, childrenMap, 0))
                            .toList(),
                      ),
                    );
                  }
                  return const SizedBox.shrink();
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Keeps a node when it is in the selected department, plus its
  /// ancestors (so the chain to the root stays visible) and its
  /// descendants (so its subtree stays visible).
  List<OrgNode> _filterByDepartment(List<OrgNode> nodes, String dept) {
    final byId = {for (final n in nodes) n.id: n};
    final keep = <String>{};
    for (final node in nodes) {
      if (node.department != dept) continue;
      // The node itself + its subtree.
      final queue = <OrgNode>[node];
      while (queue.isNotEmpty) {
        final current = queue.removeLast();
        if (!keep.add(current.id)) continue;
        queue.addAll(
          nodes.where((n) => n.managerId == current.id),
        );
      }
      // Its ancestors up to the root.
      OrgNode? ancestor = byId[node.managerId];
      while (ancestor != null && keep.add(ancestor.id)) {
        ancestor = byId[ancestor.managerId];
      }
    }
    return nodes.where((n) => keep.contains(n.id)).toList();
  }

  Map<String, List<OrgNode>> _buildChildrenMap(List<OrgNode> nodes) {
    final ids = nodes.map((n) => n.id).toSet();
    final map = <String, List<OrgNode>>{};
    for (final node in nodes) {
      final managerId = node.managerId;
      if (managerId != null && ids.contains(managerId)) {
        map.putIfAbsent(managerId, () => []).add(node);
      }
    }
    return map;
  }

  List<OrgNode> _findRoots(List<OrgNode> nodes) {
    final ids = nodes.map((n) => n.id).toSet();
    return nodes
        .where((n) => n.managerId == null || !ids.contains(n.managerId))
        .toList();
  }

  String _subtitle(OrgNode node) {
    final parts = [node.title, node.department, node.role ?? '']
        .where((s) => s.trim().isNotEmpty)
        .toList();
    return parts.join(' • ');
  }

  Widget _buildTreeView(
    OrgNode node,
    Map<String, List<OrgNode>> childrenMap,
    int depth,
  ) {
    final children = childrenMap[node.id] ?? [];
    final subtitle = _subtitle(node);

    if (children.isEmpty) {
      return Padding(
        padding: EdgeInsets.only(left: depth * 24),
        child: ListTile(
          leading: CircleAvatar(
            backgroundColor: Theme.of(context)
                .colorScheme
                .primary
                .withValues(alpha: 0.1),
            child: Icon(
              Icons.person,
              color: Theme.of(context).colorScheme.primary,
            ),
          ),
          title: Text(
            node.employeeName,
            style: const TextStyle(fontWeight: FontWeight.bold),
          ),
          subtitle: subtitle.isEmpty ? null : Text(subtitle),
        ),
      );
    }

    return Padding(
      padding: EdgeInsets.only(left: depth * 24),
      child: Theme(
        data: ThemeData(dividerColor: Colors.transparent),
        child: ExpansionTile(
          initiallyExpanded: depth < 2,
          leading: CircleAvatar(
            backgroundColor: Theme.of(context).colorScheme.primary,
            child: const Icon(Icons.person, color: Colors.white),
          ),
          title: Text(
            node.employeeName,
            style: const TextStyle(fontWeight: FontWeight.bold),
          ),
          subtitle: subtitle.isEmpty ? null : Text(subtitle),
          children: children
              .map((c) => _buildTreeView(c, childrenMap, depth + 1))
              .toList(),
        ),
      ),
    );
  }
}
