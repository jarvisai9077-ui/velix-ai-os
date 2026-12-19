import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Switch, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { del, post, put, useM, useQ } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Btn, Card, Field, Header, Loading, Options, RoundBtn, Sheet, StatusPill, timeAgo, useBottomSpace, useText } from "@/src/ui";

const COND = [{ key: "always", label: "Always" }, { key: "if_previous_succeeded", label: "If previous succeeded" }, { key: "if_previous_contains", label: "If previous contains…" }];

export default function WorkflowScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === "new";
  const s = useStyles();
  const t = useText();
  const router = useRouter();
  const toast = useToast();
  const { colors } = useTheme();
  const bottom = useBottomSpace(false);
  const q = useQ<any>(isNew ? null : `/workflows/${id}`);
  const agents = useQ<any[]>("/agents");
  const runs = useQ<any[]>(isNew ? null : "/runs", 5000);
  const [f, setF] = useState<any>({ name: "", description: "", trigger: { type: "manual", every_minutes: 60 }, enabled: true, steps: [] });
  const [err, setErr] = useState("");
  const [confirm, setConfirm] = useState(false);
  useEffect(() => { if (q.data) setF(q.data); }, [q.data]);
  const save = useM((b: any) => (isNew ? post("/workflows", b) : put(`/workflows/${id}`, b)));
  const run = useM(() => post("/runs", { workflow_id: id }));
  const remove = useM(() => del(`/workflows/${id}`));
  const setStep = (i: number, k: string, v: any) => setF((p: any) => ({ ...p, steps: p.steps.map((x: any, j: number) => (j === i ? { ...x, [k]: v } : x)) }));
  const move = (i: number, d: number) => setF((p: any) => {
    const st = [...p.steps]; const j = i + d;
    if (j < 0 || j >= st.length) return p;
    [st[i], st[j]] = [st[j], st[i]];
    return { ...p, steps: st };
  });
  const agentItems = [{ key: "core", label: "VELIX Core" }, ...(agents.data ?? []).map((a) => ({ key: a.id, label: a.name }))];

  const submit = () => {
    if (!f.name.trim()) return setErr("Workflow name is required");
    if (f.steps.some((x: any) => !x.instruction.trim())) return setErr("Every step needs an instruction");
    setErr("");
    save.mutate({ name: f.name, description: f.description, trigger: f.trigger, enabled: f.enabled,
      steps: f.steps.map((x: any) => ({ ...x, agent_id: x.agent_id === "core" ? null : x.agent_id })) }, {
      onSuccess: (r: any) => { toast.show("Workflow saved", "success"); if (isNew) router.replace(`/workflow/${r.id}`); }, onError: (e) => toast.show(e.message, "error"),
    });
  };
  if (!isNew && q.isLoading) return <View style={s.root}><Header title="Workflow" /><Loading /></View>;
  const wfRuns = (runs.data ?? []).filter((r) => r.workflow_id === id);

  return (
    <View style={s.root}>
      <Header title={isNew ? "New workflow" : f.name || "Workflow"} right={!isNew && <RoundBtn icon="trash-2" testID="workflow-delete-button" onPress={() => setConfirm(true)} />} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content, { paddingBottom: bottom }]}>
        <Card style={{ gap: 12 }}>
          <Field label="Name *" value={f.name} onChangeText={(v) => setF({ ...f, name: v })} placeholder="Invoice reminder workflow" testID="workflow-name-input" />
          <Field label="Description" value={f.description} onChangeText={(v) => setF({ ...f, description: v })} testID="workflow-description-input" />
          <Text style={t.label}>Trigger</Text>
          <Options testIDPrefix="workflow-trigger" items={[{ key: "manual", label: "Manual" }, { key: "interval", label: "Schedule" }]} selected={[f.trigger.type]} onToggle={(k) => setF({ ...f, trigger: { ...f.trigger, type: k } })} />
          {f.trigger.type === "interval" && <>
            <Options testIDPrefix="workflow-interval" items={[[60, "Hourly"], [180, "Every 3h"], [720, "Every 12h"], [1440, "Daily"], [10080, "Weekly"]].map(([k, l]) => ({ key: String(k), label: String(l) }))}
              selected={[String(f.trigger.every_minutes)]} onToggle={(k) => setF({ ...f, trigger: { ...f.trigger, every_minutes: Number(k) } })} />
            <Text style={t.small}>Scheduled runs execute on the VELIX server, not on your phone, so they work even when the app is closed. Sensitive actions still wait for your approval.</Text>
          </>}
          <View style={s.row}>
            <Text style={[t.h3, { flex: 1 }]}>Enabled</Text>
            <Switch testID="workflow-enabled-switch" value={f.enabled} onValueChange={(v) => setF({ ...f, enabled: v })} trackColor={{ true: colors.brandPrimary, false: colors.borderStrong }} thumbColor={colors.surfaceSecondary} />
          </View>
        </Card>
        {f.steps.map((st: any, i: number) => (
          <Card key={i} style={{ gap: 10 }} testID={`workflow-step-${i}`}>
            <View style={s.row}>
              <Text style={[t.h3, { flex: 1 }]}>Step {i + 1}</Text>
              <RoundBtn icon="arrow-up" testID={`workflow-step-up-${i}`} onPress={() => move(i, -1)} />
              <RoundBtn icon="arrow-down" testID={`workflow-step-down-${i}`} onPress={() => move(i, 1)} />
              <RoundBtn icon="x" testID={`workflow-step-remove-${i}`} onPress={() => setF({ ...f, steps: f.steps.filter((_: any, j: number) => j !== i) })} />
            </View>
            <Text style={t.label}>Agent</Text>
            <Options testIDPrefix={`workflow-step-agent-${i}`} items={agentItems} selected={[st.agent_id ?? "core"]} onToggle={(k) => setStep(i, "agent_id", k)} />
            <Field label="Action / instruction" value={st.instruction} onChangeText={(v) => setStep(i, "instruction", v)} multiline placeholder="e.g. Find unpaid invoice emails from the last 7 days" testID={`workflow-step-instruction-${i}`} />
            <Text style={t.label}>Condition</Text>
            <Options testIDPrefix={`workflow-step-cond-${i}`} items={i === 0 ? COND.slice(0, 1) : COND} selected={[st.condition]} onToggle={(k) => setStep(i, "condition", k)} />
            {st.condition === "if_previous_contains" && <Field value={st.condition_value} onChangeText={(v) => setStep(i, "condition_value", v)} placeholder="text to look for" testID={`workflow-step-condvalue-${i}`} />}
          </Card>
        ))}
        <Btn variant="light" icon="plus" label="Add step" testID="workflow-add-step" onPress={() => setF({ ...f, steps: [...f.steps, { agent_id: "core", instruction: "", condition: "always", condition_value: "" }] })} />
        {!!err && <Text style={[t.body, { color: colors.onErrorTint }]} testID="workflow-error">{err}</Text>}
        <Btn label={isNew ? "Create workflow" : "Save workflow"} icon="check" loading={save.isPending} onPress={submit} testID="workflow-save-button" />
        {!isNew && <>
          <Btn variant="light" label="Run now" icon="play" loading={run.isPending} disabled={!q.data?.steps?.length} testID="workflow-run-button"
            onPress={() => run.mutate(undefined, { onSuccess: (r: any) => router.push(`/run/${r.id}`), onError: (e) => toast.show(e.message, "error") })} />
          <Text style={t.label}>Execution history</Text>
          {wfRuns.length === 0 ? <Text style={t.small}>Not run yet.</Text> : wfRuns.map((r) => (
            <Card key={r.id} style={{ gap: 4 }} onPress={() => router.push(`/run/${r.id}`)} testID={`workflow-run-${r.id}`}>
              <View style={s.row}><Text style={[t.body, { flex: 1 }]} numberOfLines={1}>{r.title}</Text><StatusPill status={r.status} /></View>
              <Text style={t.small}>{timeAgo(r.created_at)}</Text>
              {r.error && <Text style={[t.small, { color: colors.onErrorTint }]} numberOfLines={2}>{r.error}</Text>}
            </Card>
          ))}
        </>}
      </KeyboardAwareScrollView>
      <Sheet visible={confirm} onClose={() => setConfirm(false)} title="Delete workflow?">
        <Btn variant="danger" label="Delete workflow" loading={remove.isPending} testID="workflow-delete-confirm"
          onPress={() => remove.mutate(undefined, { onSuccess: () => { setConfirm(false); router.back(); }, onError: (e) => toast.show(e.message, "error") })} />
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 20, gap: 14, maxWidth: 800, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
}));
