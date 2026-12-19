import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, Switch, Text, View } from "react-native";

import { post, put, useM, useQ } from "@/src/api";
import { loadThemePref, saveThemePref, ThemePref } from "@/src/prefs";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Btn, Card, Header, Options, Pill, Sheet, useBottomSpace, useText } from "@/src/ui";

export default function Settings() {
  const s = useStyles();
  const t = useText();
  const router = useRouter();
  const toast = useToast();
  const { colors } = useTheme();
  const bottom = useBottomSpace(false);
  const ws = useQ<any>("/workspace");
  const meta = useQ<any>("/meta");
  const [theme, setTheme] = useState<ThemePref>("system");
  const [confirm, setConfirm] = useState(false);
  const [st, setSt] = useState<any>(null);
  useEffect(() => { loadThemePref().then(setTheme); }, []);
  useEffect(() => { if (ws.data?.settings && !st) setSt(ws.data.settings); }, [ws.data, st]);
  const saveSt = useM((b: any) => put("/settings", b));
  const reset = useM(() => post("/workspace/reset"));
  const update = (patch: any) => {
    const next = { ...st, ...patch };
    setSt(next);
    saveSt.mutate(next, { onSuccess: () => toast.show("Settings saved"), onError: (e) => toast.show(e.message, "error") });
  };
  const sw = (v: boolean, on: (v: boolean) => void, id: string) => (
    <Switch testID={id} value={v} onValueChange={on} trackColor={{ true: colors.brandPrimary, false: colors.borderStrong }} thumbColor={colors.surfaceSecondary} />
  );

  return (
    <View style={s.root}>
      <Header title="Settings" />
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: bottom }]}>
        <Text style={t.label}>Appearance</Text>
        <Card style={{ gap: 10 }}>
          <Text style={t.h3}>Theme</Text>
          <Options testIDPrefix="settings-theme" items={[{ key: "system", label: "System" }, { key: "light", label: "Light" }, { key: "dark", label: "Dark" }]} selected={[theme]}
            onToggle={(k) => { setTheme(k as ThemePref); saveThemePref(k as ThemePref); }} />
        </Card>

        <Text style={t.label}>AI model</Text>
        <Card style={s.between}>
          <View style={{ flex: 1 }}><Text style={t.h3}>{meta.data?.model ?? "Claude Sonnet 5.5"}</Text><Text style={t.small}>Used for planning, chat and every agent. Keys stay on the server.</Text></View>
          <Pill label="Active" t="success" />
        </Card>

        {st && <>
          <Text style={t.label}>Default agent settings</Text>
          <Card style={{ gap: 12 }}>
            <Text style={t.h3}>Default execution limit</Text>
            <Options testIDPrefix="settings-max-steps" items={[3, 5, 8, 12, 20].map((n) => ({ key: String(n), label: `${n} steps` }))} selected={[String(st.default_max_steps)]} onToggle={(k) => update({ default_max_steps: Number(k) })} />
            <View style={s.between}><View style={{ flex: 1 }}><Text style={t.h3}>Approve email drafts too</Text><Text style={t.small}>Ask before any agent creates a Gmail draft</Text></View>{sw(st.approve_drafts, (v) => update({ approve_drafts: v }), "settings-approve-drafts")}</View>
          </Card>
          <Text style={t.label}>Memory</Text>
          <Card style={s.between}>
            <View style={{ flex: 1 }}><Text style={t.h3}>Workspace memory</Text><Text style={t.small}>Let agents read saved memories as context</Text></View>
            {sw(st.memory_enabled, (v) => update({ memory_enabled: v }), "settings-memory-switch")}
          </Card>
        </>}

        <Text style={t.label}>Permissions & integrations</Text>
        <Card style={{ gap: 10 }}>
          <Text style={t.small}>Permissions are set per agent in the Agent Builder. Sending emails, creating events and writing Notion pages always require your approval.</Text>
          <View style={s.wrap}>{Object.values(meta.data?.permissions ?? {}).map((p: any) => <Pill key={p} label={p} t="neutral" />)}</View>
          <View style={s.wrap}>
            <Btn small variant="light" label="Integrations" icon="share-2" onPress={() => router.push("/apps")} testID="settings-integrations-link" />
            <Btn small variant="light" label="Approvals" icon="shield" onPress={() => router.push({ pathname: "/notifications", params: { tab: "approvals" } })} testID="settings-approvals-link" />
            <Btn small variant="light" label="Audit log" icon="clock" onPress={() => router.push("/activity")} testID="settings-audit-link" />
          </View>
        </Card>

        <Text style={t.label}>Usage</Text>
        <Card style={s.between} testID="settings-usage">
          <View style={{ flex: 1 }}><Text style={t.h3}>{ws.data?.usage?.runs ?? 0} runs · {ws.data?.usage?.llm_calls ?? 0} AI calls</Text><Text style={t.small}>AI usage is billed to the owner’s Emergent balance.</Text></View>
        </Card>

        <Text style={t.label}>Data management</Text>
        <Card style={{ gap: 10 }}>
          <Text style={t.small}>Your workspace is private to this installation. Reinstalling the app creates a new empty workspace.</Text>
          <Btn variant="danger" label="Reset workspace data" icon="trash-2" onPress={() => setConfirm(true)} testID="settings-reset-button" />
        </Card>

        <Text style={t.label}>Application</Text>
        <Card style={{ gap: 6 }} testID="settings-app-info">
          <Text style={t.h3}>VELIX · Step 1</Text>
          <Text style={t.small}>Version {Constants.expoConfig?.version ?? "1.0.0"}</Text>
          <Text style={t.small}>Workspace {ws.data?.id?.slice(0, 8) ?? "…"} · {ws.data?.is_owner ? "owner integrations unlocked" : "integrations locked"}</Text>
          <Text style={t.small}>Step 2: web research, browser automation, payments, CRM, WhatsApp, Telegram, Sheets and phone notifications.</Text>
        </Card>
      </ScrollView>
      <Sheet visible={confirm} onClose={() => setConfirm(false)} title="Reset workspace?">
        <Text style={t.muted}>Deletes all agents, teams, tasks, projects, workflows, memory, chats and history in this workspace. This cannot be undone.</Text>
        <Btn variant="danger" label="Delete everything" loading={reset.isPending} testID="settings-reset-confirm"
          onPress={() => reset.mutate(undefined, { onSuccess: () => { setConfirm(false); toast.show("Workspace reset"); router.replace("/home"); }, onError: (e) => toast.show(e.message, "error") })} />
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 20, gap: 10, maxWidth: 800, width: "100%", alignSelf: "center" },
  between: { flexDirection: "row", alignItems: "center", gap: 12 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
}));
