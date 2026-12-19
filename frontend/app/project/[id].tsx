import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { del, post, put, useM, useQ } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Btn, Card, Field, Header, Loading, Options, RoundBtn, Sheet, StatusPill, timeAgo, useBottomSpace, useText } from "@/src/ui";
import { isDate, tog } from "@/src/util";

export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === "new";
  const s = useStyles();
  const t = useText();
  const router = useRouter();
  const toast = useToast();
  const { colors } = useTheme();
  const bottom = useBottomSpace(false);
  const ov = useQ<any>(isNew ? null : `/projects/${id}/overview`);
  const agents = useQ<any[]>("/agents");
  const teams = useQ<any[]>("/teams");
  const [f, setF] = useState<any>({ name: "", description: "", status: "active", deadline: "", agent_ids: [], team_ids: [] });
  const [err, setErr] = useState("");
  const [confirm, setConfirm] = useState(false);
  useEffect(() => { if (ov.data?.project) setF({ ...ov.data.project, deadline: ov.data.project.deadline ?? "" }); }, [ov.data]);
  const save = useM((b: any) => (isNew ? post("/projects", b) : put(`/projects/${id}`, b)));
  const remove = useM(() => del(`/projects/${id}`));

  const submit = () => {
    if (!f.name.trim()) return setErr("Project name is required");
    if (f.deadline && !isDate(f.deadline)) return setErr("Deadline must be YYYY-MM-DD");
    setErr("");
    save.mutate({ name: f.name, description: f.description, status: f.status, deadline: f.deadline || null, agent_ids: f.agent_ids, team_ids: f.team_ids }, {
      onSuccess: (r: any) => { toast.show("Project saved", "success"); if (isNew) router.replace(`/project/${r.id}`); }, onError: (e) => toast.show(e.message, "error"),
    });
  };
  if (!isNew && ov.isLoading) return <View style={s.root}><Header title="Project" /><Loading /></View>;
  const o = ov.data;

  return (
    <View style={s.root}>
      <Header title={isNew ? "New project" : f.name || "Project"} right={!isNew && <RoundBtn icon="trash-2" testID="project-delete-button" onPress={() => setConfirm(true)} />} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content, { paddingBottom: bottom }]}>
        {o && (
          <Card style={{ gap: 8 }} testID="project-progress">
            <Text style={t.label}>Progress</Text>
            <View style={s.track}><View style={[s.fill, { width: `${o.progress.total ? (o.progress.done / o.progress.total) * 100 : 0}%` }]} /></View>
            <Text style={t.small}>{o.progress.done}/{o.progress.total} tasks completed · {o.files.length} files</Text>
          </Card>
        )}
        <Card style={{ gap: 12 }}>
          <Field label="Project name *" value={f.name} onChangeText={(v) => setF({ ...f, name: v })} placeholder="Q1 Launch" testID="project-name-input" />
          <Field label="Description" value={f.description} onChangeText={(v) => setF({ ...f, description: v })} multiline testID="project-description-input" />
          <Text style={t.label}>Status</Text>
          <Options testIDPrefix="project-status" items={[{ key: "active", label: "Active" }, { key: "on_hold", label: "On hold" }, { key: "completed", label: "Completed" }]} selected={[f.status]} onToggle={(k) => setF({ ...f, status: k })} />
          <Field label="Deadline (YYYY-MM-DD)" value={f.deadline} onChangeText={(v) => setF({ ...f, deadline: v })} testID="project-deadline-input" />
          <Text style={t.label}>Assigned agents</Text>
          <Options testIDPrefix="project-agent" items={(agents.data ?? []).map((a) => ({ key: a.id, label: a.name }))} selected={f.agent_ids} onToggle={(k) => setF({ ...f, agent_ids: tog(f.agent_ids, k) })} />
          <Text style={t.label}>Assigned teams</Text>
          <Options testIDPrefix="project-team" items={(teams.data ?? []).map((a) => ({ key: a.id, label: a.name }))} selected={f.team_ids} onToggle={(k) => setF({ ...f, team_ids: tog(f.team_ids, k) })} />
        </Card>
        {!!err && <Text style={[t.body, { color: colors.onErrorTint }]} testID="project-error">{err}</Text>}
        <Btn label={isNew ? "Create project" : "Save project"} icon="check" loading={save.isPending} onPress={submit} testID="project-save-button" />
        {o && <>
          <View style={s.row}><Text style={[t.label, { flex: 1 }]}>Project tasks</Text>
            <Btn small variant="light" icon="plus" label="Add task" testID="project-add-task" onPress={() => router.push({ pathname: "/task/[id]", params: { id: "new", project_id: id } })} /></View>
          {o.tasks.length === 0 ? <Text style={t.small}>No tasks yet.</Text> : o.tasks.map((x: any) => (
            <Card key={x.id} style={s.row} onPress={() => router.push(`/task/${x.id}`)} testID={`project-task-${x.id}`}>
              <Text style={[t.body, { flex: 1 }]} numberOfLines={1}>{x.title}</Text><StatusPill status={x.status} />
            </Card>
          ))}
          <View style={s.row}><Text style={[t.label, { flex: 1 }]}>Project files</Text>
            <Btn small variant="light" icon="upload" label="Files" testID="project-open-files" onPress={() => router.push({ pathname: "/files", params: { project_id: id } })} /></View>
          {o.files.length === 0 ? <Text style={t.small}>No files linked.</Text> : o.files.map((x: any) => <Text key={x.id} style={t.body}>• {x.original_filename}</Text>)}
          <Text style={t.label}>Activity</Text>
          {o.activity.length === 0 ? <Text style={t.small}>No activity yet.</Text> : o.activity.map((a: any) => <Text key={a.id} style={t.small}>{timeAgo(a.created_at)} · {a.message}</Text>)}
        </>}
      </KeyboardAwareScrollView>
      <Sheet visible={confirm} onClose={() => setConfirm(false)} title="Delete project?">
        <Text style={t.muted}>Tasks and files stay in your workspace.</Text>
        <Btn variant="danger" label="Delete project" loading={remove.isPending} testID="project-delete-confirm"
          onPress={() => remove.mutate(undefined, { onSuccess: () => { setConfirm(false); router.back(); }, onError: (e) => toast.show(e.message, "error") })} />
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 20, gap: 14, maxWidth: 800, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  track: { height: 6, borderRadius: 3, backgroundColor: c.surfaceTertiary, overflow: "hidden" },
  fill: { height: 6, backgroundColor: c.brandPrimary },
}));
