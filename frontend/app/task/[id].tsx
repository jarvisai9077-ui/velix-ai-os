import Feather from "@react-native-vector-icons/feather";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { del, post, put, useM, useQ } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Btn, Card, Field, Header, Loading, MD, Options, RoundBtn, Sheet, StatusPill, timeAgo, useBottomSpace, useText } from "@/src/ui";
import { isDate, tog } from "@/src/util";

const STATUSES = ["pending", "planning", "in_progress", "waiting_approval", "completed", "failed", "cancelled"];
const label = (k: string) => k.replace("_", " ").replace(/^./, (c) => c.toUpperCase());

export default function TaskScreen() {
  const { id, project_id } = useLocalSearchParams<{ id: string; project_id?: string }>();
  const isNew = id === "new";
  const s = useStyles();
  const t = useText();
  const router = useRouter();
  const toast = useToast();
  const { colors } = useTheme();
  const bottom = useBottomSpace(false);
  const q = useQ<any>(isNew ? null : `/tasks/${id}`, 5000);
  const agents = useQ<any[]>("/agents");
  const teams = useQ<any[]>("/teams");
  const projects = useQ<any[]>("/projects");
  const tasks = useQ<any[]>("/tasks");
  const runs = useQ<any[]>(isNew ? null : "/runs", 5000);
  const [f, setF] = useState<any>({ title: "", description: "", priority: "medium", deadline: "", status: "pending", agent_id: null, team_id: null, project_id: project_id ?? null, subtasks: [], depends_on: [] });
  const [sub, setSub] = useState("");
  const [err, setErr] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { if (q.data && !loaded) { setF({ ...q.data, deadline: q.data.deadline ?? "" }); setLoaded(true); } }, [q.data, loaded]);
  const save = useM((b: any) => (isNew ? post("/tasks", b) : put(`/tasks/${id}`, b)));
  const run = useM(() => post("/runs", { task_id: id }));
  const remove = useM(() => del(`/tasks/${id}`));

  const body = () => ({ title: f.title, description: f.description, priority: f.priority, deadline: f.deadline || null, status: f.status, agent_id: f.agent_id,
    team_id: f.team_id, project_id: f.project_id, subtasks: f.subtasks, depends_on: f.depends_on });
  const submit = (after?: () => void) => {
    if (!f.title.trim()) return setErr("Title is required");
    if (f.deadline && !isDate(f.deadline)) return setErr("Deadline must be YYYY-MM-DD");
    setErr("");
    save.mutate(body(), { onSuccess: (r: any) => { toast.show("Task saved", "success"); if (isNew) router.replace(`/task/${r.id}`); after?.(); }, onError: (e) => toast.show(e.message, "error") });
  };

  if (!isNew && q.isLoading) return <View style={s.root}><Header title="Task" /><Loading /></View>;
  const taskRuns = (runs.data ?? []).filter((r) => r.task_id === id);
  const running = ["planning", "in_progress", "waiting_approval"].includes(q.data?.status);

  return (
    <View style={s.root}>
      <Header title={isNew ? "New task" : "Task details"} right={!isNew && <RoundBtn icon="trash-2" testID="task-delete-button" onPress={() => setConfirm(true)} />} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content, { paddingBottom: bottom }]}>
        {!isNew && (
          <Card style={{ gap: 10 }}>
            <View style={s.row}><Text style={[t.h3, { flex: 1 }]}>Execution</Text><StatusPill status={q.data?.status} testID="task-status" /></View>
            <Text style={t.small}>Runs with {f.team_id ? "the assigned team" : f.agent_id ? "the assigned agent" : "VELIX Core (no agent assigned)"}.</Text>
            <Btn label={running ? "Running…" : "Run task"} icon="play" disabled={running} loading={run.isPending} testID="task-run-button"
              onPress={() => run.mutate(undefined, { onSuccess: (r: any) => router.push(`/run/${r.id}`), onError: (e) => toast.show(e.message, "error") })} />
            {q.data?.result && <><Text style={t.label}>Result</Text><View testID="task-result"><MD text={q.data.result} /></View></>}
          </Card>
        )}
        <Card style={{ gap: 12 }}>
          <Field label="Title *" value={f.title} onChangeText={(v) => setF({ ...f, title: v })} placeholder="e.g. Draft replies to customer emails" testID="task-title-input" />
          <Field label="Description" value={f.description} onChangeText={(v) => setF({ ...f, description: v })} multiline testID="task-description-input" />
          <Text style={t.label}>Priority</Text>
          <Options testIDPrefix="task-priority" items={["low", "medium", "high", "urgent"].map((k) => ({ key: k, label: label(k) }))} selected={[f.priority]} onToggle={(k) => setF({ ...f, priority: k })} />
          <Field label="Deadline (YYYY-MM-DD)" value={f.deadline} onChangeText={(v) => setF({ ...f, deadline: v })} placeholder="2026-12-31" testID="task-deadline-input" />
          <Text style={t.label}>Status</Text>
          <Options testIDPrefix="task-status-option" items={STATUSES.map((k) => ({ key: k, label: label(k) }))} selected={[f.status]} onToggle={(k) => setF({ ...f, status: k })} />
        </Card>
        <Card style={{ gap: 12 }}>
          <Text style={t.label}>Assign to agent</Text>
          <Options testIDPrefix="task-agent" items={[{ key: "none", label: "None" }, ...(agents.data ?? []).map((a) => ({ key: a.id, label: a.name }))]}
            selected={[f.agent_id ?? "none"]} onToggle={(k) => setF({ ...f, agent_id: k === "none" ? null : k, team_id: k === "none" ? f.team_id : null })} />
          <Text style={t.label}>Or assign to team</Text>
          <Options testIDPrefix="task-team" items={[{ key: "none", label: "None" }, ...(teams.data ?? []).map((a) => ({ key: a.id, label: a.name }))]}
            selected={[f.team_id ?? "none"]} onToggle={(k) => setF({ ...f, team_id: k === "none" ? null : k, agent_id: k === "none" ? f.agent_id : null })} />
          <Text style={t.label}>Project</Text>
          <Options testIDPrefix="task-project" items={[{ key: "none", label: "None" }, ...(projects.data ?? []).map((a) => ({ key: a.id, label: a.name }))]}
            selected={[f.project_id ?? "none"]} onToggle={(k) => setF({ ...f, project_id: k === "none" ? null : k })} />
          <Text style={t.label}>Depends on</Text>
          {(tasks.data ?? []).filter((x) => x.id !== id).length === 0 ? <Text style={t.small}>No other tasks.</Text> : (
            <Options testIDPrefix="task-dependency" items={tasks.data!.filter((x) => x.id !== id).map((x) => ({ key: x.id, label: x.title }))} selected={f.depends_on} onToggle={(k) => setF({ ...f, depends_on: tog(f.depends_on, k) })} />
          )}
        </Card>
        <Card style={{ gap: 10 }}>
          <Text style={t.label}>Subtasks</Text>
          {f.subtasks.map((st: any, i: number) => (
            <View key={st.id ?? i} style={s.row}>
              <Pressable testID={`task-subtask-toggle-${i}`} hitSlop={8} onPress={() => setF({ ...f, subtasks: f.subtasks.map((x: any, j: number) => (j === i ? { ...x, done: !x.done } : x)) })}>
                <Feather name={st.done ? "check-square" : "square"} size={20} color={colors.onSurface} />
              </Pressable>
              <Text style={[t.body, { flex: 1 }, st.done && { textDecorationLine: "line-through", color: colors.muted }]}>{st.title}</Text>
              <Pressable testID={`task-subtask-remove-${i}`} hitSlop={8} onPress={() => setF({ ...f, subtasks: f.subtasks.filter((_: any, j: number) => j !== i) })}>
                <Feather name="x" size={18} color={colors.muted} />
              </Pressable>
            </View>
          ))}
          <View style={s.row}>
            <View style={{ flex: 1 }}><Field value={sub} onChangeText={setSub} placeholder="Add a subtask" testID="task-subtask-input" /></View>
            <Btn small label="Add" icon="plus" disabled={!sub.trim()} testID="task-subtask-add" onPress={() => { setF({ ...f, subtasks: [...f.subtasks, { title: sub.trim(), done: false }] }); setSub(""); }} />
          </View>
        </Card>
        {!!err && <Text style={[t.body, { color: colors.onErrorTint }]} testID="task-error">{err}</Text>}
        <Btn label={isNew ? "Create task" : "Save changes"} icon="check" loading={save.isPending} onPress={() => submit()} testID="task-save-button" />
        {!isNew && <>
          <Text style={t.label}>Execution history</Text>
          {taskRuns.length === 0 ? <Text style={t.small}>Not executed yet.</Text> : taskRuns.map((r) => (
            <Card key={r.id} style={s.row} onPress={() => router.push(`/run/${r.id}`)} testID={`task-run-${r.id}`}>
              <View style={{ flex: 1 }}><Text style={t.body} numberOfLines={1}>{r.executor}</Text><Text style={t.small}>{timeAgo(r.created_at)}</Text></View>
              <StatusPill status={r.status} />
            </Card>
          ))}
        </>}
      </KeyboardAwareScrollView>
      <Sheet visible={confirm} onClose={() => setConfirm(false)} title="Delete task?">
        <Text style={t.muted}>This removes the task. Execution history stays in Activity.</Text>
        <Btn variant="danger" label="Delete task" loading={remove.isPending} testID="task-delete-confirm"
          onPress={() => remove.mutate(undefined, { onSuccess: () => { setConfirm(false); router.back(); }, onError: (e) => toast.show(e.message, "error") })} />
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 20, gap: 14, maxWidth: 800, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
}));
