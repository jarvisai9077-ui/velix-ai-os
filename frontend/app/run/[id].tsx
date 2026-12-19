import Feather from "@react-native-vector-icons/feather";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ScrollView, Text, View } from "react-native";

import { post, useM, useQ } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Btn, Card, ErrorView, Header, IconName, Loading, MD, Pill, StatusPill, timeAgo, useBottomSpace, useText } from "@/src/ui";

const ACTIVE = ["planning", "running", "waiting_approval", "paused"];
const EV_ICON: Record<string, IconName> = {
  status: "radio", thought: "message-square", tool_call: "tool", tool_result: "check-circle", error: "alert-triangle",
  warning: "alert-circle", approval: "shield", output: "file-text", team_step: "users", info: "info", control: "sliders",
};

export default function RunScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useStyles();
  const t = useText();
  const router = useRouter();
  const toast = useToast();
  const { colors } = useTheme();
  const bottom = useBottomSpace(false);
  const q = useQ<any>(`/runs/${id}`, 2000);
  const approvals = useQ<any[]>("/approvals", 3000);
  const ctl = useM((action: string) => post(`/runs/${id}/control`, { action }));
  const decide = useM((v: { id: string; decision: string }) => post(`/approvals/${v.id}/decide`, { decision: v.decision }));
  const r = q.data;
  const pending = r && (approvals.data ?? []).find((a) => a.run_id === r.id && a.status === "pending");

  const control = (a: string) => ctl.mutate(a, {
    onSuccess: (res: any) => { if (a === "retry" && res?.id) router.replace(`/run/${res.id}`); else toast.show(`${a} requested`); },
    onError: (e) => toast.show(e.message, "error"),
  });

  if (q.isLoading) return <View style={s.root}><Header title="Execution" /><Loading /></View>;
  if (q.error || !r) return <View style={s.root}><Header title="Execution" /><ErrorView message={(q.error as Error)?.message ?? "Not found"} onRetry={q.refetch} /></View>;

  const active = ACTIVE.includes(r.status);
  const pct = r.progress?.total ? Math.round((r.progress.done / r.progress.total) * 100) : 0;
  const tools = Object.entries(r.tool_usage ?? {});

  return (
    <View style={s.root}>
      <Header title="Execution" />
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: bottom }]}>
        <Card style={{ gap: 10 }}>
          <View style={s.row}><Text style={[t.h2, { flex: 1 }]} numberOfLines={3} testID="run-title">{r.title}</Text><StatusPill status={r.status} testID="run-status" /></View>
          <Text style={t.small}>{r.executor}{r.current_agent && r.current_agent !== r.executor ? ` · now: ${r.current_agent}` : ""}</Text>
          <View style={s.track}><View style={[s.fill, { width: `${pct}%` }]} /></View>
          <Text style={t.small} testID="run-progress">
            {r.progress?.done ?? 0}/{r.progress?.total ?? 1} {r.team_id ? "agents" : r.workflow_id ? "steps" : "parts"} done · reasoning step {r.step}{r.max_steps ? ` of max ${r.max_steps}` : ""}
          </Text>
          <Text style={t.small}>Started {r.started_at ? timeAgo(r.started_at) : "—"}{r.completed_at ? ` · finished ${timeAgo(r.completed_at)}` : ""}</Text>
          {tools.length > 0 && <View style={s.wrap}>{tools.map(([k, v]) => <Pill key={k} label={`${k.replace("_", ".")} ×${v}`} t="neutral" icon="tool" />)}</View>}
          <View style={s.wrap}>
            {(r.status === "running" || r.status === "planning") && r.control !== "pause" && <Btn small variant="light" icon="pause" label="Pause" onPress={() => control("pause")} testID="run-pause-button" />}
            {(r.status === "paused" || r.control === "pause") && active && <Btn small variant="light" icon="play" label="Resume" onPress={() => control("resume")} testID="run-resume-button" />}
            {active && <Btn small variant="danger" icon="square" label="Stop" onPress={() => control("stop")} testID="run-stop-button" />}
            {(r.status === "failed" || r.status === "stopped") && <Btn small icon="rotate-ccw" label="Retry" onPress={() => control("retry")} testID="run-retry-button" />}
          </View>
          <Text style={t.small}>Pause/stop take effect between reasoning steps.</Text>
        </Card>

        {pending && (
          <Card style={{ gap: 10, backgroundColor: colors.warningTint, borderColor: colors.warningTint }} testID="run-approval-card">
            <Text style={[t.h3, { color: colors.onWarningTint }]}><Feather name="shield" size={15} /> Approval needed</Text>
            <Text style={[t.body, { color: colors.onWarningTint }]}>{pending.agent_name} wants to run {pending.tool}</Text>
            <Text style={[t.mono, { color: colors.onWarningTint }]}>{JSON.stringify(pending.args, null, 2).slice(0, 1200)}</Text>
            <View style={s.wrap}>
              <Btn small icon="check" label="Approve" loading={decide.isPending} testID="run-approve-button" onPress={() => decide.mutate({ id: pending.id, decision: "approved" }, { onError: (e) => toast.show(e.message, "error") })} />
              <Btn small variant="light" icon="x" label="Reject" testID="run-reject-button" onPress={() => decide.mutate({ id: pending.id, decision: "rejected" }, { onError: (e) => toast.show(e.message, "error") })} />
            </View>
          </Card>
        )}

        {r.error && <Card style={{ backgroundColor: colors.errorTint, borderColor: colors.errorTint }} testID="run-error"><Text style={[t.body, { color: colors.onErrorTint }]}>{r.error}</Text></Card>}
        {r.output && (
          <Card style={{ gap: 8 }} testID="run-output">
            <Text style={t.label}>Result</Text>
            <MD text={r.output} />
          </Card>
        )}

        <Text style={[t.label, { marginTop: 6 }]}>Execution log</Text>
        <Card style={{ gap: 12 }} testID="run-events">
          {(r.events ?? []).map((e: any) => (
            <View key={e.id} style={s.ev}>
              <Feather name={EV_ICON[e.type] ?? "circle"} size={14} color={e.type === "error" ? colors.onErrorTint : colors.muted} style={{ marginTop: 2 }} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={t.body} numberOfLines={e.type === "output" ? 6 : undefined}>{e.message}</Text>
                <Text style={t.small}>{e.agent ? `${e.agent} · ` : ""}{e.type.replace("_", " ")} · {timeAgo(e.created_at)}</Text>
                {e.data?.args && <Text style={t.mono} numberOfLines={4}>{JSON.stringify(e.data.args)}</Text>}
                {e.data?.preview && <Text style={t.mono} numberOfLines={4}>{e.data.preview}</Text>}
              </View>
            </View>
          ))}
          {active && <Text style={t.small}>Live · updates every 2s</Text>}
        </Card>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 20, gap: 14, maxWidth: 800, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  track: { height: 6, borderRadius: 3, backgroundColor: c.surfaceTertiary, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3, backgroundColor: c.brandPrimary },
  ev: { flexDirection: "row", gap: 10 },
}));
