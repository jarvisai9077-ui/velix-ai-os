import Feather from "@react-native-vector-icons/feather";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { post, useM, useQ } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Btn, Card, ErrorView, Header, Loading, Options, Pill, useBottomSpace, useText } from "@/src/ui";

const NAMES: Record<string, string> = { gmail: "Gmail", googlecalendar: "Google Calendar", notion: "Notion", web_research: "Web Research", browser: "Browser Automation" };

export default function Plan() {
  const { text } = useLocalSearchParams<{ text: string }>();
  const s = useStyles();
  const t = useText();
  const router = useRouter();
  const toast = useToast();
  const { colors } = useTheme();
  const bottom = useBottomSpace(false);
  const agents = useQ<any[]>("/agents");
  const teams = useQ<any[]>("/teams");
  const plan = useM(() => post("/command/plan", { text }));
  const run = useM((b: any) => post("/runs", b));
  const saveTask = useM(() => post("/tasks", { title: String(text).slice(0, 120), description: String(text) }));
  const [who, setWho] = useState("core");

  useEffect(() => {
    if (text) plan.mutate(undefined, { onSuccess: (d: any) => d.recommended_agent_id && setWho(d.recommended_agent_id) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const p: any = plan.data;
  const executors = [{ key: "core", label: "VELIX Core" }, ...(agents.data ?? []).map((a) => ({ key: a.id, label: a.name })),
    ...(teams.data ?? []).map((tm) => ({ key: `team:${tm.id}`, label: `Team · ${tm.name}` }))];

  const start = () => {
    const body = who.startsWith("team:") ? { team_id: who.slice(5), input: text } : { agent_id: who, input: text };
    run.mutate(body, { onSuccess: (r: any) => router.replace(`/run/${r.id}`), onError: (e) => toast.show(e.message, "error") });
  };

  return (
    <View style={s.root}>
      <Header title="Execution plan" />
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: bottom }]}>
        <Card><Text style={t.label}>Your request</Text><Text style={[t.body, { marginTop: 6 }]} testID="plan-request-text">{text}</Text></Card>
        {plan.isPending ? (
          <View style={{ alignItems: "center", gap: 10 }}><Loading /><Text style={t.small}>Understanding your request and checking capabilities…</Text></View>
        ) : plan.error ? (
          <ErrorView message={plan.error.message} onRetry={() => plan.mutate(undefined)} />
        ) : p && (
          <>
            <Card style={{ gap: 8 }} testID="plan-understanding">
              <Text style={t.label}>Understanding</Text>
              <Text style={t.body}>{p.understanding}</Text>
              {p.capabilities?.length > 0 && <View style={s.wrap}>{p.capabilities.map((c: string) => <Pill key={c} label={c} t="info" />)}</View>}
            </Card>
            <Card style={{ gap: 12 }} testID="plan-steps">
              <Text style={t.label}>Plan</Text>
              {(p.steps ?? []).map((st: any, i: number) => (
                <View key={i} style={s.step}>
                  <View style={s.num}><Text style={[t.small, { color: colors.onBrandPrimary }]}>{i + 1}</Text></View>
                  <View style={{ flex: 1 }}><Text style={t.body}>{st.title}</Text>{!!st.uses && <Text style={t.small}>{st.uses}</Text>}</View>
                </View>
              ))}
            </Card>
            <Card style={{ gap: 8 }} testID="plan-capability-check">
              <Text style={t.label}>Capability check</Text>
              <View style={s.wrap}>
                {(p.available_integrations ?? []).map((i: string) => <Pill key={i} label={`${NAMES[i] ?? i} ready`} t="success" icon="check" />)}
                {(p.missing_integrations ?? []).map((i: string) => <Pill key={i} label={`${NAMES[i] ?? i} unavailable`} t="error" icon="x" />)}
              </View>
              {p.needs_approval?.length > 0 && (
                <Text style={t.small}><Feather name="shield" size={12} /> Needs your approval: {p.needs_approval.join(", ")}</Text>
              )}
              {!!p.notes && <Text style={t.small}>{p.notes}</Text>}
            </Card>
            {p.can_execute ? (
              <>
                <Text style={t.label}>Run with</Text>
                <Options testIDPrefix="plan-executor" items={executors} selected={[who]} onToggle={setWho} />
                <Btn label="Approve plan & run" icon="play" loading={run.isPending} onPress={start} testID="plan-run-button" />
              </>
            ) : (
              <Card style={{ backgroundColor: colors.errorTint, borderColor: colors.errorTint }} testID="plan-blocked">
                <Text style={[t.body, { color: colors.onErrorTint }]}>
                  This request can’t be executed yet: it needs {(p.missing_integrations ?? []).map((i: string) => NAMES[i] ?? i).join(", ")}, which {p.missing_integrations?.length > 1 ? "are" : "is"} not connected (planned for Step 2). Nothing was run.
                </Text>
              </Card>
            )}
            <Btn variant="light" label="Save as task" icon="check-square" loading={saveTask.isPending} testID="plan-save-task-button"
              onPress={() => saveTask.mutate(undefined, { onSuccess: (x: any) => { toast.show("Task saved", "success"); router.replace(`/task/${x.id}`); }, onError: (e) => toast.show(e.message, "error") })} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 20, gap: 14, maxWidth: 800, width: "100%", alignSelf: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  step: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  num: { width: 22, height: 22, borderRadius: 11, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center", marginTop: 1 },
}));
