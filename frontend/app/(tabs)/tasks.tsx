import Feather from "@react-native-vector-icons/feather";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";

import { useQ } from "@/src/api";
import { usesNativeTabs } from "@/src/navigation";
import { F, makeStyles, useTheme } from "@/src/theme";
import { Card, Empty, ErrorView, Loading, Options, Pill, StatusPill, TextTabs, TopBar, useBottomSpace, useText } from "@/src/ui";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export const TASK_STATUSES = ["pending", "planning", "in_progress", "waiting_approval", "completed", "failed", "cancelled"];
const PRI_TONE: Record<string, any> = { low: "neutral", medium: "info", high: "warning", urgent: "error" };

function deadlineMatch(d: string | null, f: string) {
  if (f === "all") return true;
  if (!d) return f === "none";
  const day = new Date(d).getTime();
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const t0 = today.getTime();
  if (f === "overdue") return day < t0;
  if (f === "today") return day >= t0 && day < t0 + 86400000;
  if (f === "week") return day >= t0 && day < t0 + 7 * 86400000;
  return false;
}

export default function Tasks() {
  const s = useStyles();
  const t = useText();
  const router = useRouter();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const bottom = useBottomSpace();
  const [mode, setMode] = useState("list");
  const [status, setStatus] = useState("all");
  const [pri, setPri] = useState("all");
  const [dl, setDl] = useState("all");
  const { data, isLoading, error, refetch, isRefetching } = useQ<any[]>("/tasks", 6000);
  const filtered = useMemo(() => (data ?? []).filter((x) => (status === "all" || x.status === status) && (pri === "all" || x.priority === pri) && deadlineMatch(x.deadline, dl)), [data, status, pri, dl]);

  const TaskCard = ({ x, w }: { x: any; w?: number }) => (
    <Card style={[s.task, w ? { width: w } : null]} onPress={() => router.push(`/task/${x.id}`)} testID={`task-card-${x.id}`}>
      <View style={s.taskTop}>
        <Text style={[t.h3, { flex: 1 }]} numberOfLines={2}>{x.title}</Text>
        <Pill label={x.priority} t={PRI_TONE[x.priority]} />
      </View>
      {!!x.description && <Text style={t.small} numberOfLines={2}>{x.description}</Text>}
      <View style={s.taskMeta}>
        <StatusPill status={x.status} />
        {x.deadline && <Text style={t.small}><Feather name="clock" size={11} /> {x.deadline.slice(0, 10)}</Text>}
        {x.subtasks?.length > 0 && <Text style={t.small}>{x.subtasks.filter((st: any) => st.done).length}/{x.subtasks.length} subtasks</Text>}
      </View>
    </Card>
  );

  return (
    <View style={s.root}>
      <TopBar title="Tasks" />
      <View style={s.headRow}>
        <View style={s.toggle}>
          {["list", "board"].map((m) => (
            <Pressable key={m} testID={`tasks-mode-${m}`} onPress={() => setMode(m)} style={[s.toggleItem, mode === m && s.toggleOn]}>
              <Feather name={m === "list" ? "list" : "columns"} size={15} color={mode === m ? colors.onBrandPrimary : colors.onSurface} />
              <Text style={[s.toggleText, mode === m && { color: colors.onBrandPrimary }]}>{m === "list" ? "List" : "Board"}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <TextTabs testIDPrefix="tasks-status" value={status} onChange={setStatus}
        items={[{ key: "all", label: "All" }, ...TASK_STATUSES.map((k) => ({ key: k, label: k.replace("_", " ").replace(/^./, (c) => c.toUpperCase()) }))]} />
      <View style={s.filters}>
        <Options testIDPrefix="tasks-filter" selected={[pri, dl]} onToggle={(k) => {
          if (["all-p", "low", "medium", "high", "urgent"].includes(k)) setPri(k === "all-p" ? "all" : pri === k ? "all" : k);
          else setDl(dl === k ? "all" : k);
        }} items={[{ key: "low", label: "Low" }, { key: "medium", label: "Medium" }, { key: "high", label: "High" }, { key: "urgent", label: "Urgent" },
          { key: "overdue", label: "Overdue" }, { key: "today", label: "Due today" }, { key: "week", label: "This week" }, { key: "none", label: "No deadline" }]} />
      </View>
      {isLoading ? <Loading /> : error ? <ErrorView message={(error as Error).message} onRetry={refetch} /> : mode === "list" ? (
        <ScrollView contentContainerStyle={[s.list, { paddingBottom: bottom + 64 }]} refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.onSurface} />}>
          {filtered.length === 0 ? <Empty icon="check-square" title="No tasks here" body="Create a task and assign it to an agent or team." testID="tasks-empty" /> : filtered.map((x) => <TaskCard key={x.id} x={x} />)}
        </ScrollView>
      ) : (
        <ScrollView horizontal contentContainerStyle={[s.board, { paddingBottom: bottom + 64 }]}>
          {TASK_STATUSES.filter((k) => status === "all" || k === status).map((k) => {
            const col = filtered.filter((x) => x.status === k);
            return (
              <View key={k} style={s.col} testID={`board-column-${k}`}>
                <View style={s.colHead}><StatusPill status={k} /><Text style={t.small}>{col.length}</Text></View>
                <ScrollView contentContainerStyle={{ gap: 10 }}>
                  {col.map((x) => <TaskCard key={x.id} x={x} />)}
                  {col.length === 0 && <Text style={[t.small, { padding: 8 }]}>No tasks</Text>}
                </ScrollView>
              </View>
            );
          })}
        </ScrollView>
      )}
      <Pressable testID="tasks-create-fab" onPress={() => router.push("/task/new")}
        style={[s.fab, { bottom: usesNativeTabs ? insets.bottom + 16 : insets.bottom + 88 }]}>
        <Feather name="plus" size={24} color={colors.onBrandPrimary} />
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  headRow: { paddingHorizontal: 20, paddingTop: 4, flexDirection: "row" },
  toggle: { flexDirection: "row", backgroundColor: c.surfaceSecondary, borderRadius: 999, padding: 4, borderWidth: 1, borderColor: c.border },
  toggleItem: { height: 36, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, borderRadius: 999 },
  toggleOn: { backgroundColor: c.brandPrimary },
  toggleText: { fontFamily: F.medium, fontSize: 13, color: c.onSurface },
  filters: { paddingHorizontal: 20, paddingBottom: 8 },
  list: { paddingHorizontal: 20, gap: 10, maxWidth: 1000, width: "100%", alignSelf: "center" },
  task: { gap: 8, padding: 14 },
  taskTop: { flexDirection: "row", gap: 8, alignItems: "flex-start" },
  taskMeta: { flexDirection: "row", gap: 10, alignItems: "center", flexWrap: "wrap" },
  board: { paddingHorizontal: 20, gap: 12 },
  col: { width: 270, backgroundColor: c.surfaceTertiary, borderRadius: 16, padding: 10, gap: 10 },
  colHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  fab: { position: "absolute", right: 20, width: 56, height: 56, borderRadius: 28, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center", elevation: 6, shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
}));
