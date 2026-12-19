import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { del, post, put, useM, useQ } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Btn, Card, Field, Header, Loading, Options, RoundBtn, Sheet, StatusPill, timeAgo, useBottomSpace, useText } from "@/src/ui";
import { tog } from "@/src/util";

export default function TeamScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === "new";
  const s = useStyles();
  const t = useText();
  const router = useRouter();
  const toast = useToast();
  const { colors } = useTheme();
  const bottom = useBottomSpace(false);
  const q = useQ<any>(isNew ? null : `/teams/${id}`);
  const agents = useQ<any[]>("/agents");
  const runs = useQ<any[]>(isNew ? null : "/runs", 5000);
  const [f, setF] = useState<any>({ name: "", description: "", rules: "", leader_agent_id: null, members: [] });
  const [task, setTask] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { if (q.data) setF(q.data); }, [q.data]);
  const save = useM((b: any) => (isNew ? post("/teams", b) : put(`/teams/${id}`, b)));
  const run = useM((input: string) => post("/runs", { team_id: id, input }));
  const remove = useM(() => del(`/teams/${id}`));
  const name = (aid: string) => agents.data?.find((a) => a.id === aid)?.name ?? "Removed agent";

  const toggleMember = (aid: string) => setF((p: any) => {
    const has = p.members.some((m: any) => m.agent_id === aid);
    const members = has ? p.members.filter((m: any) => m.agent_id !== aid).map((m: any) => ({ ...m, depends_on: m.depends_on.filter((d: string) => d !== aid) }))
      : [...p.members, { agent_id: aid, role: "", responsibility: "", depends_on: [] }];
    return { ...p, members, leader_agent_id: has && p.leader_agent_id === aid ? null : p.leader_agent_id };
  });
  const setMember = (i: number, k: string, v: any) => setF((p: any) => ({ ...p, members: p.members.map((m: any, j: number) => (j === i ? { ...m, [k]: v } : m)) }));

  const submit = () => {
    if (!f.name.trim()) return setErr("Team name is required");
    if (f.members.length === 0) return setErr("Add at least one agent");
    setErr("");
    save.mutate({ name: f.name, description: f.description, rules: f.rules, leader_agent_id: f.leader_agent_id, members: f.members }, {
      onSuccess: (r: any) => { toast.show("Team saved", "success"); if (isNew) router.replace(`/team/${r.id}`); },
      onError: (e) => toast.show(e.message, "error"),
    });
  };

  if (!isNew && q.isLoading) return <View style={s.root}><Header title="Team" /><Loading /></View>;
  const teamRuns = (runs.data ?? []).filter((r) => r.team_id === id);

  return (
    <View style={s.root}>
      <Header title={isNew ? "New team" : f.name || "Team"} right={!isNew && <RoundBtn icon="trash-2" testID="team-delete-button" onPress={() => setConfirm(true)} />} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content, { paddingBottom: bottom }]}>
        {!isNew && (
          <Card style={{ gap: 10 }}>
            <Text style={t.h3}>Assign a task to this team</Text>
            <Field value={task} onChangeText={setTask} multiline placeholder="e.g. Build a launch marketing plan for our new app" testID="team-run-input" />
            <Btn label="Run team" icon="play" disabled={!task.trim()} loading={run.isPending} testID="team-run-button"
              onPress={() => run.mutate(task, { onSuccess: (r: any) => { setTask(""); router.push(`/run/${r.id}`); }, onError: (e) => toast.show(e.message, "error") })} />
            <Text style={t.small}>Agents execute in dependency order; each gets the real outputs of the agents it depends on. The leader combines the results.</Text>
          </Card>
        )}
        <Card style={{ gap: 12 }}>
          <Field label="Team name *" value={f.name} onChangeText={(v) => setF({ ...f, name: v })} placeholder="Marketing Team" testID="team-name-input" />
          <Field label="Description" value={f.description} onChangeText={(v) => setF({ ...f, description: v })} testID="team-description-input" />
          <Field label="Collaboration rules" value={f.rules} onChangeText={(v) => setF({ ...f, rules: v })} multiline placeholder="e.g. Keep outputs under 300 words, cite assumptions" testID="team-rules-input" />
        </Card>
        <Card style={{ gap: 12 }}>
          <Text style={t.label}>Members</Text>
          {(agents.data ?? []).length === 0 ? <Text style={t.small}>Install or create agents first.</Text> : (
            <Options testIDPrefix="team-member" items={agents.data!.map((a) => ({ key: a.id, label: a.name }))} selected={f.members.map((m: any) => m.agent_id)} onToggle={toggleMember} />
          )}
          {f.members.length > 0 && <>
            <Text style={t.label}>Team leader</Text>
            <Options testIDPrefix="team-leader" items={f.members.map((m: any) => ({ key: m.agent_id, label: name(m.agent_id) }))} selected={f.leader_agent_id ? [f.leader_agent_id] : []}
              onToggle={(k) => setF({ ...f, leader_agent_id: f.leader_agent_id === k ? null : k })} />
          </>}
        </Card>
        {f.members.map((m: any, i: number) => (
          <Card key={m.agent_id} style={{ gap: 10 }} testID={`team-member-card-${i}`}>
            <Text style={t.h3}>{i + 1}. {name(m.agent_id)}</Text>
            <Field label="Role" value={m.role} onChangeText={(v) => setMember(i, "role", v)} placeholder="e.g. Researcher" testID={`team-member-role-${i}`} />
            <Field label="Responsibility" value={m.responsibility} onChangeText={(v) => setMember(i, "responsibility", v)} placeholder="What this agent delivers" testID={`team-member-resp-${i}`} />
            {f.members.length > 1 && <>
              <Text style={t.label}>Depends on</Text>
              <Options testIDPrefix={`team-member-dep-${i}`} items={f.members.filter((o: any) => o.agent_id !== m.agent_id).map((o: any) => ({ key: o.agent_id, label: name(o.agent_id) }))}
                selected={m.depends_on} onToggle={(k) => setMember(i, "depends_on", tog(m.depends_on, k))} />
            </>}
          </Card>
        ))}
        {!!err && <Text style={[t.body, { color: colors.onErrorTint }]} testID="team-error">{err}</Text>}
        <Btn label={isNew ? "Create team" : "Save team"} icon="check" loading={save.isPending} onPress={submit} testID="team-save-button" />
        {!isNew && <>
          <Text style={t.label}>Team activity</Text>
          {teamRuns.length === 0 ? <Text style={t.small}>No team runs yet.</Text> : teamRuns.map((r) => (
            <Card key={r.id} style={s.row} onPress={() => router.push(`/run/${r.id}`)} testID={`team-run-${r.id}`}>
              <View style={{ flex: 1 }}><Text style={t.body} numberOfLines={1}>{r.title}</Text><Text style={t.small}>{r.progress?.done}/{r.progress?.total} agents · {timeAgo(r.created_at)}</Text></View>
              <StatusPill status={r.status} />
            </Card>
          ))}
        </>}
      </KeyboardAwareScrollView>
      <Sheet visible={confirm} onClose={() => setConfirm(false)} title="Delete team?">
        <Text style={t.muted}>The agents themselves are kept.</Text>
        <Btn variant="danger" label="Delete team" loading={remove.isPending} testID="team-delete-confirm"
          onPress={() => remove.mutate(undefined, { onSuccess: () => { setConfirm(false); router.back(); }, onError: (e) => toast.show(e.message, "error") })} />
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 20, gap: 14, maxWidth: 800, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
}));
