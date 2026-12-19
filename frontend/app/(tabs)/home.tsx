import Feather from "@react-native-vector-icons/feather";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";

import { useQ } from "@/src/api";
import { F, makeStyles, useTheme } from "@/src/theme";
import {
  Card, Empty, ErrorView, IconName, IconTile, Loading, Pill, Section, StatusPill, TopBar, timeAgo, useBottomSpace, useText,
} from "@/src/ui";

const EXAMPLES = [
  "Check my emails and draft replies to important customers",
  "What's on my calendar this week?",
  "Build a marketing strategy for my business",
  "Organize my project tasks and prepare a weekly report",
];

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good Morning" : h < 18 ? "Good Afternoon" : "Good Evening";
}
const pad = (n?: number) => String(n ?? 0).padStart(2, "0");

export default function Home() {
  const router = useRouter();
  const s = useStyles();
  const t = useText();
  const { colors } = useTheme();
  const bottom = useBottomSpace();
  const { width } = useWindowDimensions();
  const cols = width > 700 ? 3 : 2;
  const cardW = (Math.min(width, 1000) - 40 - 12 * (cols - 1)) / cols;
  const { data, isLoading, error, refetch, isRefetching } = useQ<any>("/dashboard", 8000);
  const [cmd, setCmd] = useState("");

  const go = (text: string) => {
    if (text.trim().length < 3) return;
    router.push({ pathname: "/plan", params: { text: text.trim() } });
    setCmd("");
  };

  const quick: { icon: IconName; label: string; to: string; dark?: boolean; id: string }[] = [
    { icon: "zap", label: "New\nAutomation", to: "/workflow/new", id: "new-automation" },
    { icon: "share-2", label: "Connect\nAPI", to: "/apps", id: "connect-api" },
    { icon: "message-circle", label: "AI\nAssistant", to: "/assistant", id: "assistant" },
    { icon: "plus", label: "Create\nAgent", to: "/builder", dark: true, id: "create-agent" },
  ];

  return (
    <View style={s.root}>
      <TopBar logo />
      <ScrollView
        contentContainerStyle={[s.content, { paddingBottom: bottom }]}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.onSurface} />}
        keyboardShouldPersistTaps="handled"
      >
        <Animated.View entering={FadeInDown.duration(350)}>
          <Text style={s.greet}>{greeting()}</Text>
          <Text style={t.h1} testID="dashboard-title">AI Command Center</Text>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(60).duration(350)} style={s.cmdCard}>
          <TextInput
            testID="command-input"
            value={cmd}
            onChangeText={setCmd}
            placeholder="Describe a task for your agents…"
            placeholderTextColor={colors.muted}
            style={s.cmdInput}
            multiline
          />
          <Pressable testID="command-submit-button" onPress={() => go(cmd)} style={[s.cmdSend, cmd.trim().length < 3 && { opacity: 0.4 }]}>
            <Feather name="arrow-up" size={18} color={colors.onBrandPrimary} />
          </Pressable>
        </Animated.View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.exRow}>
          {EXAMPLES.map((e, i) => (
            <Pressable key={e} testID={`command-example-${i}`} onPress={() => go(e)} style={s.ex}>
              <Text style={s.exText} numberOfLines={1}>{e}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <View style={s.quickRow}>
          {quick.map((q) => (
            <Pressable key={q.id} testID={`quick-${q.id}`} onPress={() => router.push(q.to as any)} style={s.quick}>
              {({ pressed }) => (
                <>
                  <View style={[s.quickCircle, q.dark && s.quickDark, pressed && { transform: [{ scale: 0.94 }] }]}>
                    <Feather name={q.icon} size={q.dark ? 24 : 19} color={q.dark ? colors.onBrandPrimary : colors.onSurface} />
                  </View>
                  <Text style={s.quickLabel}>{q.label}</Text>
                </>
              )}
            </Pressable>
          ))}
        </View>

        {isLoading ? <Loading /> : error ? <ErrorView message={(error as Error).message} onRetry={refetch} /> : data && (
          <>
            <View style={s.statsRow}>
              {[
                ["Active Runs", data.stats.active_runs, "stat-active-runs"],
                ["APIs Connected", data.stats.connected, "stat-apis-connected"],
                ["Installed Agents", data.stats.agents, "stat-agents"],
              ].map(([l, v, id]) => (
                <Pressable key={id as string} style={s.stat} testID={id as string} onPress={() => router.push(id === "stat-active-runs" ? "/active" : id === "stat-agents" ? "/agents" : "/apps")}>
                  <View style={s.statBar} />
                  <Text style={s.statLabel}>{l}</Text>
                  <Text style={s.statNum}>{pad(v as number)}</Text>
                </Pressable>
              ))}
            </View>

            {data.stats.pending_approvals > 0 && (
              <Card style={s.approval} onPress={() => router.push({ pathname: "/notifications", params: { tab: "approvals" } })} testID="pending-approvals-banner">
                <Feather name="shield" size={18} color={colors.onWarningTint} />
                <Text style={[t.body, { flex: 1, color: colors.onWarningTint }]}>
                  {data.stats.pending_approvals} action{data.stats.pending_approvals > 1 ? "s" : ""} waiting for your approval
                </Text>
                <Feather name="chevron-right" size={18} color={colors.onWarningTint} />
              </Card>
            )}

            <Section title="Tasks" action="Open" onAction={() => router.push("/tasks")} testID="tasks-view-all" />
            <Card style={s.taskStats}>
              {[
                ["Running", data.stats.tasks_running, "info"],
                ["Completed", data.stats.tasks_completed, "success"],
                ["Failed", data.stats.tasks_failed, "error"],
                ["Pending", data.stats.tasks_pending, "neutral"],
              ].map(([l, v, tn]) => (
                <View key={l as string} style={s.taskStat} testID={`task-stat-${(l as string).toLowerCase()}`}>
                  <Text style={s.taskNum}>{v as number}</Text>
                  <Pill label={l as string} t={tn as any} />
                </View>
              ))}
            </Card>

            <Section title="Active agents" action="View all" onAction={() => router.push({ pathname: "/agents", params: { view: "mine" } })} testID="agents-view-all" />
            {data.agents.length === 0 ? (
              <Card><Empty icon="cpu" title="No agents yet" body="Install one from the marketplace or build your own." action="Explore agents" onAction={() => router.push("/agents")} testID="dashboard-agents-empty" /></Card>
            ) : (
              <View style={s.grid}>
                {data.agents.map((a: any, i: number) => (
                  <Animated.View key={a.id} entering={FadeInDown.delay(i * 50).duration(300)} style={{ width: cardW }}>
                    <Card style={s.agentCard} onPress={() => router.push(`/agent/${a.id}`)} testID={`dashboard-agent-${a.id}`}>
                      <View style={s.agentTop}>
                        <Text style={s.agentName} numberOfLines={2}>{a.name}</Text>
                        <IconTile icon={a.icon} size={30} />
                      </View>
                      <Text style={t.small} numberOfLines={2}>{a.description || "Custom agent"}</Text>
                      {a.last_status === "failed" ? <Pill label={`Failed ${timeAgo(a.last_at)}`} t="error" />
                        : a.last_status === "paused" ? <Pill label={`Paused ${timeAgo(a.last_at)}`} t="error" />
                        : ["running", "planning", "waiting_approval"].includes(a.last_status) ? <StatusPill status={a.last_status} />
                        : <Pill label={`${a.runs_today} run${a.runs_today === 1 ? "" : "s"} today`} t={a.runs_today ? "success" : "info"} icon="activity" />}
                    </Card>
                  </Animated.View>
                ))}
              </View>
            )}

            <Section title="Running now" action="Monitor" onAction={() => router.push("/active")} testID="active-view-all" />
            {data.active_runs.length === 0 ? (
              <Card><Text style={t.muted}>No agent is running. Describe a task above to start one.</Text></Card>
            ) : data.active_runs.map((r: any) => (
              <Card key={r.id} style={s.runRow} onPress={() => router.push(`/run/${r.id}`)} testID={`dashboard-run-${r.id}`}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={t.h3} numberOfLines={1}>{r.title}</Text>
                  <Text style={t.small}>{r.executor} · step {r.step}{r.max_steps ? ` of ${r.max_steps}` : ""}</Text>
                </View>
                <StatusPill status={r.status} />
              </Card>
            ))}

            <Section title="Connected tools" action="Manage" onAction={() => router.push("/apps")} testID="integrations-view-all" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
              {data.integrations.map((i: any) => (
                <Card key={i.key} style={s.intCard} onPress={() => router.push("/apps")} testID={`dashboard-integration-${i.key}`}>
                  <IconTile icon={i.icon} size={30} />
                  <Text style={t.h3} numberOfLines={1}>{i.name}</Text>
                  <StatusPill status={i.status === "connected" ? "connected" : i.status} />
                </Card>
              ))}
            </ScrollView>

            {data.teams.length > 0 && (
              <>
                <Section title="Agent teams" action="View all" onAction={() => router.push("/teams")} testID="teams-view-all" />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                  {data.teams.map((tm: any) => (
                    <Card key={tm.id} style={s.intCard} onPress={() => router.push(`/team/${tm.id}`)} testID={`dashboard-team-${tm.id}`}>
                      <IconTile icon="users" size={30} />
                      <Text style={t.h3} numberOfLines={1}>{tm.name}</Text>
                      <Text style={t.small}>{tm.members.length} agents</Text>
                    </Card>
                  ))}
                </ScrollView>
              </>
            )}

            <Section title="Recent activity" action="History" onAction={() => router.push("/activity")} testID="activity-view-all" />
            <Card style={{ gap: 12 }}>
              {data.activity.length === 0 ? <Text style={t.muted}>Nothing yet.</Text> : data.activity.map((a: any) => (
                <View key={a.id} style={s.actRow}>
                  <View style={s.actDot} />
                  <Text style={[t.body, { flex: 1 }]} numberOfLines={2}>{a.message}</Text>
                  <Text style={t.small}>{timeAgo(a.created_at)}</Text>
                </View>
              ))}
            </Card>

            <Section title="Usage" />
            <Card style={s.taskStats} testID="usage-card">
              <View style={s.taskStat}><Text style={s.taskNum}>{data.workspace.usage?.runs ?? 0}</Text><Text style={t.small}>Agent runs</Text></View>
              <View style={s.taskStat}><Text style={s.taskNum}>{data.workspace.usage?.llm_calls ?? 0}</Text><Text style={t.small}>AI calls</Text></View>
              <View style={s.taskStat}><Text style={s.taskNum}>{data.stats.workflows}</Text><Text style={t.small}>Workflows on</Text></View>
            </Card>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: 20, paddingTop: 8, maxWidth: 1000, width: "100%", alignSelf: "center" },
  greet: { fontFamily: F.regular, fontSize: 15, color: c.onSurface, marginTop: 12, marginBottom: 4 },
  cmdCard: { marginTop: 20, flexDirection: "row", alignItems: "flex-end", gap: 8, backgroundColor: c.surfaceSecondary, borderRadius: 24, borderWidth: 1, borderColor: c.border, padding: 8, paddingLeft: 16 },
  cmdInput: { flex: 1, minHeight: 40, maxHeight: 120, fontFamily: F.regular, fontSize: 15, color: c.onSurface, paddingTop: 10 },
  cmdSend: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  exRow: { gap: 8, paddingVertical: 10 },
  ex: { height: 36, flexShrink: 0, justifyContent: "center", paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: c.border, maxWidth: 260 },
  exText: { fontFamily: F.regular, fontSize: 12, color: c.muted },
  quickRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 16 },
  quick: { alignItems: "center", gap: 8, width: 76 },
  quickCircle: { width: 56, height: 56, borderRadius: 28, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
  quickDark: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  quickLabel: { fontFamily: F.regular, fontSize: 11, color: c.onSurface, textAlign: "center", lineHeight: 14 },
  statsRow: { flexDirection: "row", gap: 12, marginTop: 24 },
  stat: { flex: 1, gap: 6 },
  statBar: { height: 14, borderRadius: 3, backgroundColor: c.surfaceTertiary, marginBottom: 4 },
  statLabel: { fontFamily: F.regular, fontSize: 12, color: c.muted },
  statNum: { fontFamily: F.light, fontSize: 30, color: c.onSurface },
  approval: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 20, backgroundColor: c.warningTint, borderColor: c.warningTint },
  taskStats: { flexDirection: "row", justifyContent: "space-between" },
  taskStat: { alignItems: "center", gap: 6, flex: 1 },
  taskNum: { fontFamily: F.light, fontSize: 24, color: c.onSurface },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  agentCard: { gap: 10, minHeight: 140, padding: 14 },
  agentTop: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  agentName: { flex: 1, fontFamily: F.regular, fontSize: 15, color: c.onSurface },
  runRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 10 },
  intCard: { width: 150, gap: 8, padding: 14 },
  actRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  actDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.onSurface },
}));
