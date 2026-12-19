import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, Switch, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { del, post, put, useM, useQ } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Btn, Card, ErrorView, Field, Header, IconTile, Loading, Pill, RoundBtn, Sheet, StatusPill, timeAgo, useBottomSpace, useText } from "@/src/ui";
import { INTEGRATIONS } from "@/src/util";

export default function AgentDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useStyles();
  const t = useText();
  const router = useRouter();
  const toast = useToast();
  const { colors } = useTheme();
  const bottom = useBottomSpace(false);
  const q = useQ<any>(`/agents/${id}`);
  const runs = useQ<any[]>(`/agents/${id}/runs`, 5000);
  const meta = useQ<any>("/meta");
  const [input, setInput] = useState("");
  const [confirm, setConfirm] = useState(false);
  const run = useM((text: string) => post("/runs", { agent_id: id, input: text }));
  const dup = useM(() => post(`/agents/${id}/duplicate`));
  const remove = useM(() => del(`/agents/${id}`));
  const publish = useM((v: boolean) => put(`/agents/${id}`, { ...strip(q.data), published_private: v }));
  const a = q.data;

  if (q.isLoading) return <View style={s.root}><Header title="Agent" /><Loading /></View>;
  if (q.error || !a) return <View style={s.root}><Header title="Agent" /><ErrorView message={(q.error as Error)?.message ?? "Not found"} onRetry={q.refetch} /></View>;

  return (
    <View style={s.root}>
      <Header title="Agent" right={<RoundBtn icon="edit-2" testID="agent-edit-button" onPress={() => router.push({ pathname: "/builder", params: { id } })} />} />
      <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={[s.content, { paddingBottom: bottom }]}>
        <Card style={{ gap: 10 }}>
          <View style={s.row}>
            <IconTile icon={a.icon || "cpu"} size={44} />
            <View style={{ flex: 1 }}><Text style={t.h2} testID="agent-name">{a.name}</Text><Text style={t.small}>{a.role || a.category}</Text></View>
          </View>
          {!!a.description && <Text style={t.muted}>{a.description}</Text>}
          <View style={s.wrap}>
            {a.tools.map((k: string) => <Pill key={k} label={INTEGRATIONS.find((i) => i.key === k)?.label ?? k} t="info" />)}
            {a.permissions.map((p: string) => <Pill key={p} label={meta.data?.permissions?.[p] ?? p} t="warning" />)}
            <Pill label={a.memory_enabled ? "Memory on" : "Memory off"} t="neutral" />
            <Pill label={`Max ${a.max_steps} steps`} t="neutral" />
          </View>
        </Card>

        <Card style={{ gap: 10 }}>
          <Text style={t.h3}>Run or test this agent</Text>
          <Field value={input} onChangeText={setInput} multiline placeholder="What should this agent do?" testID="agent-run-input" />
          <Btn label="Run agent" icon="play" loading={run.isPending} disabled={!input.trim()} testID="agent-run-button"
            onPress={() => run.mutate(input, { onSuccess: (r: any) => { setInput(""); router.push(`/run/${r.id}`); }, onError: (e) => toast.show(e.message, "error") })} />
        </Card>

        <Card style={s.between}>
          <View style={{ flex: 1 }}><Text style={t.h3}>Private publish</Text><Text style={t.small}>Mark as a finished agent in your private library</Text></View>
          <Switch testID="agent-publish-switch" value={!!a.published_private} onValueChange={(v) => publish.mutate(v, { onError: (e) => toast.show(e.message, "error") })}
            trackColor={{ true: colors.brandPrimary, false: colors.borderStrong }} thumbColor={colors.surfaceSecondary} />
        </Card>

        <View style={s.wrap}>
          <Btn variant="light" icon="copy" label="Duplicate" loading={dup.isPending} testID="agent-duplicate-button"
            onPress={() => dup.mutate(undefined, { onSuccess: (n: any) => { toast.show("Agent duplicated", "success"); router.replace(`/agent/${n.id}`); }, onError: (e) => toast.show(e.message, "error") })} />
          <Btn variant="danger" icon="trash-2" label="Delete" onPress={() => setConfirm(true)} testID="agent-delete-button" />
        </View>

        <Text style={t.label}>Execution history</Text>
        {(runs.data ?? []).length === 0 ? <Text style={t.small}>No runs yet.</Text> : (
          <ScrollView scrollEnabled={false} contentContainerStyle={{ gap: 8 }}>
            {runs.data!.map((r) => (
              <Card key={r.id} style={s.row} onPress={() => router.push(`/run/${r.id}`)} testID={`agent-run-${r.id}`}>
                <View style={{ flex: 1 }}><Text style={t.body} numberOfLines={1}>{r.title}</Text><Text style={t.small}>{timeAgo(r.created_at)}</Text></View>
                <StatusPill status={r.status} />
              </Card>
            ))}
          </ScrollView>
        )}
      </KeyboardAwareScrollView>
      <Sheet visible={confirm} onClose={() => setConfirm(false)} title="Delete agent?">
        <Text style={t.muted}>{a.name} will be removed from your workspace. Past run history is kept.</Text>
        <Btn variant="danger" label="Delete agent" loading={remove.isPending} testID="agent-delete-confirm"
          onPress={() => remove.mutate(undefined, { onSuccess: () => { setConfirm(false); toast.show("Agent deleted"); router.back(); }, onError: (e) => toast.show(e.message, "error") })} />
      </Sheet>
    </View>
  );
}

export function strip(a: any) {
  if (!a) return a;
  const { id: _i, workspace_id: _w, created_at: _c, updated_at: _u, ...rest } = a;
  return rest;
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 20, gap: 14, maxWidth: 800, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  between: { flexDirection: "row", alignItems: "center", gap: 12 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
}));
