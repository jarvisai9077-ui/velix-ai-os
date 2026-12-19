import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Switch, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { post, put, useM, useQ } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Btn, Card, Field, Header, Loading, Options, useBottomSpace, useText } from "@/src/ui";
import { INTEGRATIONS, splitList, tog } from "@/src/util";

const ICONS = ["cpu", "mail", "calendar", "book-open", "search", "edit-3", "trending-up", "briefcase", "code", "life-buoy", "pie-chart", "zap"];
const OPTIONAL_APPROVAL = [{ key: "gmail.create_draft", label: "Draft emails" }, { key: "tasks.create", label: "Create tasks" }, { key: "memory.save", label: "Save memory" }];

export default function Builder() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const s = useStyles();
  const t = useText();
  const router = useRouter();
  const toast = useToast();
  const { colors } = useTheme();
  const bottom = useBottomSpace(false);
  const existing = useQ<any>(id ? `/agents/${id}` : null);
  const meta = useQ<any>("/meta");
  const files = useQ<any[]>("/files");
  const [f, setF] = useState<any>({
    name: "", description: "", role: "", instructions: "", goals: "", skills: "", tools: [], knowledge_file_ids: [],
    memory_enabled: true, permissions: [], max_steps: 8, approval_required: [], icon: "cpu", category: "Custom",
  });
  const [err, setErr] = useState("");
  useEffect(() => {
    if (existing.data) setF({ ...existing.data, goals: existing.data.goals.join(", "), skills: existing.data.skills.join(", ") });
  }, [existing.data]);
  const set = (k: string) => (v: any) => setF((p: any) => ({ ...p, [k]: v }));
  const save = useM((body: any) => (id ? put(`/agents/${id}`, body) : post("/agents", body)));

  const submit = () => {
    if (!f.name.trim()) return setErr("Agent name is required");
    if (!f.instructions.trim()) return setErr("Add instructions so the agent knows how to work");
    setErr("");
    const { id: _i, workspace_id: _w, created_at: _c, updated_at: _u, ...rest } = f;
    save.mutate({ ...rest, goals: splitList(f.goals), skills: splitList(f.skills) }, {
      onSuccess: (a: any) => { toast.show(id ? "Agent updated" : "Agent created", "success"); router.replace(`/agent/${a.id}`); },
      onError: (e) => toast.show(e.message, "error"),
    });
  };

  if (id && existing.isLoading) return <View style={s.root}><Header title="Edit agent" /><Loading /></View>;
  const perms = Object.entries(meta.data?.permissions ?? {}).map(([k, v]) => ({ key: k, label: v as string }));

  return (
    <View style={s.root}>
      <Header title={id ? "Edit agent" : "Agent Builder"} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content, { paddingBottom: bottom }]}>
        <Card style={s.group}>
          <Field label="Agent name *" value={f.name} onChangeText={set("name")} placeholder="e.g. Lead Reply Agent" testID="builder-name-input" />
          <Field label="Description" value={f.description} onChangeText={set("description")} placeholder="What it does in one line" testID="builder-description-input" />
          <Field label="Role" value={f.role} onChangeText={set("role")} placeholder="e.g. Customer success specialist" testID="builder-role-input" />
          <Text style={t.label}>Icon</Text>
          <Options testIDPrefix="builder-icon" items={ICONS.map((i) => ({ key: i, label: i }))} selected={[f.icon]} onToggle={set("icon")} />
        </Card>
        <Card style={s.group}>
          <Field label="Instructions *" value={f.instructions} onChangeText={set("instructions")} multiline placeholder="How should this agent work? Tone, steps, rules…" testID="builder-instructions-input" />
          <Field label="Goals (comma separated)" value={f.goals} onChangeText={set("goals")} placeholder="Reply within 1 day, Keep tone friendly" testID="builder-goals-input" />
          <Field label="Skills (comma separated)" value={f.skills} onChangeText={set("skills")} placeholder="Writing, Research" testID="builder-skills-input" />
        </Card>
        <Card style={s.group}>
          <Text style={t.label}>Connected tools</Text>
          <Options testIDPrefix="builder-tool" items={INTEGRATIONS} selected={f.tools} onToggle={(k) => set("tools")(tog(f.tools, k))} />
          <Text style={t.label}>Permissions</Text>
          <Options testIDPrefix="builder-permission" items={perms} selected={f.permissions} onToggle={(k) => set("permissions")(tog(f.permissions, k))} />
          <Text style={t.small}>A tool works only when its integration is connected and the matching permission is on.</Text>
          <Text style={t.label}>Also require approval for</Text>
          <Options testIDPrefix="builder-approval" items={OPTIONAL_APPROVAL} selected={f.approval_required} onToggle={(k) => set("approval_required")(tog(f.approval_required, k))} />
          <Text style={t.small}>Sending email, creating events and writing Notion pages always need approval.</Text>
        </Card>
        <Card style={s.group}>
          <Text style={t.label}>Knowledge sources (from Files)</Text>
          {(files.data ?? []).length === 0 ? <Text style={t.small}>Upload files in Files to use them as knowledge.</Text> : (
            <Options testIDPrefix="builder-knowledge" items={files.data!.map((x) => ({ key: x.id, label: x.original_filename }))} selected={f.knowledge_file_ids}
              onToggle={(k) => set("knowledge_file_ids")(tog(f.knowledge_file_ids, k))} />
          )}
          <View style={s.between}>
            <View style={{ flex: 1 }}><Text style={t.h3}>Long-term memory</Text><Text style={t.small}>Use and save workspace memories</Text></View>
            <Switch testID="builder-memory-switch" value={f.memory_enabled} onValueChange={set("memory_enabled")} trackColor={{ true: colors.brandPrimary, false: colors.borderStrong }} thumbColor={colors.surfaceSecondary} />
          </View>
          <Text style={t.label}>Execution limit (max reasoning steps)</Text>
          <Options testIDPrefix="builder-steps" items={[3, 5, 8, 12, 20].map((n) => ({ key: String(n), label: String(n) }))} selected={[String(f.max_steps)]} onToggle={(k) => set("max_steps")(Number(k))} />
        </Card>
        {!!err && <Text style={[t.body, { color: colors.onErrorTint }]} testID="builder-error">{err}</Text>}
        <Btn label={id ? "Save changes" : "Create agent"} icon="check" loading={save.isPending} onPress={submit} testID="builder-save-button" />
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 20, gap: 14, maxWidth: 800, width: "100%", alignSelf: "center" },
  group: { gap: 12 },
  between: { flexDirection: "row", alignItems: "center", gap: 12 },
}));
