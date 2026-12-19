import { useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { del, post, put, useM, useQ } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Btn, Card, Empty, ErrorView, Field, Header, Loading, Options, Pill, RoundBtn, SearchBar, Sheet, timeAgo, useBottomSpace, useText } from "@/src/ui";

export default function Memory() {
  const s = useStyles();
  const t = useText();
  const toast = useToast();
  const { colors } = useTheme();
  const bottom = useBottomSpace(false);
  const { data, isLoading, error, refetch, isRefetching } = useQ<any[]>("/memory");
  const agents = useQ<any[]>("/agents");
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<any>(null);
  const save = useM((m: any) => (m.id ? put(`/memory/${m.id}`, { content: m.content, agent_id: m.agent_id, tags: m.tags ?? [] }) : post("/memory", { content: m.content, agent_id: m.agent_id, tags: [] })));
  const remove = useM((id: string) => del(`/memory/${id}`));
  const name = (id: string | null) => (id ? agents.data?.find((a) => a.id === id)?.name ?? "Agent" : "All agents");
  const list = (data ?? []).filter((m) => m.content.toLowerCase().includes(q.toLowerCase()));
  return (
    <View style={s.root}>
      <Header title="Memory" right={<RoundBtn icon="plus" testID="memory-add-button" onPress={() => setEdit({ content: "", agent_id: null })} />} />
      <View style={s.pad}><SearchBar value={q} onChangeText={setQ} placeholder="Search memories" testID="memory-search-input" /></View>
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: bottom }]} refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.onSurface} />}>
        <Text style={t.small}>Agents with memory enabled read the most recent memories as context and can save new facts while they work.</Text>
        {isLoading ? <Loading /> : error ? <ErrorView message={(error as Error).message} onRetry={refetch} /> : list.length === 0 ? (
          <Empty icon="database" title="No memories" body="Add facts like your business name, tone of voice or key customers." testID="memory-empty" />
        ) : list.map((m) => (
          <Card key={m.id} style={{ gap: 8 }} onPress={() => setEdit(m)} testID={`memory-item-${m.id}`}>
            <Text style={t.body}>{m.content}</Text>
            <View style={s.row}><Pill label={name(m.agent_id)} t="info" />{m.source && <Pill label={`by ${m.source}`} t="neutral" />}<Text style={t.small}>{timeAgo(m.updated_at)}</Text></View>
          </Card>
        ))}
      </ScrollView>
      <Sheet visible={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Edit memory" : "New memory"}>
        {edit && <>
          <Field value={edit.content} onChangeText={(v) => setEdit({ ...edit, content: v })} multiline placeholder="e.g. Our company is Acme Ltd, we reply in a friendly tone" testID="memory-content-input" />
          <Text style={t.label}>Visible to</Text>
          <Options testIDPrefix="memory-agent" items={[{ key: "all", label: "All agents" }, ...(agents.data ?? []).map((a) => ({ key: a.id, label: a.name }))]}
            selected={[edit.agent_id ?? "all"]} onToggle={(k) => setEdit({ ...edit, agent_id: k === "all" ? null : k })} />
          <Btn label="Save memory" loading={save.isPending} disabled={!edit.content.trim()} testID="memory-save-button"
            onPress={() => save.mutate(edit, { onSuccess: () => { toast.show("Memory saved", "success"); setEdit(null); }, onError: (e) => toast.show(e.message, "error") })} />
          {edit.id && <Btn variant="danger" label="Delete" icon="trash-2" testID="memory-delete-button"
            onPress={() => remove.mutate(edit.id, { onSuccess: () => setEdit(null), onError: (e) => toast.show(e.message, "error") })} />}
        </>}
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  pad: { paddingHorizontal: 20, paddingBottom: 8 },
  content: { paddingHorizontal: 20, gap: 10, maxWidth: 800, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
}));
