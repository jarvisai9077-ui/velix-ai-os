import Feather from "@react-native-vector-icons/feather";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { post, useM, useQ } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Btn, Card, Empty, ErrorView, Header, IconName, Loading, RoundBtn, StatusPill, TextTabs, timeAgo, useBottomSpace, useText } from "@/src/ui";

const KIND_ICON: Record<string, IconName> = { approval: "shield", completed: "check-circle", failed: "alert-triangle" };

export default function Notifications() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const s = useStyles();
  const t = useText();
  const router = useRouter();
  const toast = useToast();
  const { colors } = useTheme();
  const bottom = useBottomSpace(false);
  const [tab, setTab] = useState(params.tab === "approvals" ? "approvals" : "all");
  const notes = useQ<any[]>("/notifications", 5000);
  const approvals = useQ<any[]>("/approvals", 4000);
  const readAll = useM(() => post("/notifications/read-all"));
  const decide = useM((v: { id: string; decision: string }) => post(`/approvals/${v.id}/decide`, { decision: v.decision }));
  const pending = (approvals.data ?? []).filter((a) => a.status === "pending");
  const q = tab === "all" ? notes : approvals;

  return (
    <View style={s.root}>
      <Header title="Notifications" right={tab === "all" && <RoundBtn icon="check-circle" testID="notifications-read-all" onPress={() => readAll.mutate(undefined, { onError: (e) => toast.show(e.message, "error") })} />} />
      <TextTabs testIDPrefix="notifications-tab" value={tab} onChange={setTab} items={[{ key: "all", label: "Notifications" }, { key: "approvals", label: `Approvals${pending.length ? ` (${pending.length})` : ""}` }, { key: "history", label: "Approval history" }]} />
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: bottom }]} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={q.refetch} tintColor={colors.onSurface} />}>
        {q.isLoading ? <Loading /> : q.error ? <ErrorView message={(q.error as Error).message} onRetry={q.refetch} /> : tab === "all" ? (
          (notes.data ?? []).length === 0 ? <Empty icon="bell" title="You're all caught up" body="Agent completions, failures and approval requests show up here." testID="notifications-empty" />
            : notes.data!.map((n) => (
              <Card key={n.id} style={[s.row, !n.read && { borderColor: colors.borderStrong }]} onPress={() => n.ref && router.push(`/run/${n.ref}`)} testID={`notification-${n.id}`}>
                <Feather name={KIND_ICON[n.kind] ?? "bell"} size={18} color={n.kind === "failed" ? colors.onErrorTint : colors.onSurface} />
                <View style={{ flex: 1, gap: 2 }}><Text style={t.h3}>{n.title}</Text><Text style={t.small} numberOfLines={2}>{n.body}</Text></View>
                <View style={{ alignItems: "flex-end", gap: 4 }}>{!n.read && <View style={[s.dot, { backgroundColor: colors.error }]} />}<Text style={t.small}>{timeAgo(n.created_at)}</Text></View>
              </Card>
            ))
        ) : (() => {
          const list = tab === "approvals" ? pending : (approvals.data ?? []).filter((a) => a.status !== "pending");
          if (list.length === 0) return <Empty icon="shield" title={tab === "approvals" ? "No pending approvals" : "No decisions yet"} body="Sensitive actions like sending emails, creating events or writing Notion pages wait here for you." testID="approvals-empty" />;
          return list.map((a) => (
            <Card key={a.id} style={{ gap: 8 }} testID={`approval-${a.id}`}>
              <View style={s.rowTop}><Text style={[t.h3, { flex: 1 }]}>{a.agent_name} · {a.tool}</Text><StatusPill status={a.status} /></View>
              <Text style={t.mono} numberOfLines={8}>{JSON.stringify(a.args, null, 2)}</Text>
              <Text style={t.small}>{timeAgo(a.created_at)}{a.decided_at ? ` · decided ${timeAgo(a.decided_at)}` : ""}</Text>
              <View style={s.rowTop}>
                {a.status === "pending" && <>
                  <Btn small icon="check" label="Approve" testID={`approval-approve-${a.id}`} onPress={() => decide.mutate({ id: a.id, decision: "approved" }, { onSuccess: () => toast.show("Approved", "success"), onError: (e) => toast.show(e.message, "error") })} />
                  <Btn small variant="light" icon="x" label="Reject" testID={`approval-reject-${a.id}`} onPress={() => decide.mutate({ id: a.id, decision: "rejected" }, { onSuccess: () => toast.show("Rejected"), onError: (e) => toast.show(e.message, "error") })} />
                </>}
                <Btn small variant="outline" label="View run" testID={`approval-view-run-${a.id}`} onPress={() => router.push(`/run/${a.run_id}`)} />
              </View>
            </Card>
          ));
        })()}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: 20, paddingTop: 4, gap: 10, maxWidth: 800, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  rowTop: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  dot: { width: 8, height: 8, borderRadius: 4 },
}));
