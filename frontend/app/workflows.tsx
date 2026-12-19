import { useRouter } from "expo-router";
import { RefreshControl, ScrollView, Switch, Text, View } from "react-native";

import { put, useM, useQ } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Btn, Card, Empty, ErrorView, Header, Loading, Pill, useBottomSpace, useText } from "@/src/ui";

export default function Workflows() {
  const s = useStyles();
  const t = useText();
  const router = useRouter();
  const toast = useToast();
  const { colors } = useTheme();
  const bottom = useBottomSpace(false);
  const { data, isLoading, error, refetch, isRefetching } = useQ<any[]>("/workflows");
  const toggle = useM((w: any) => {
    const { id, workspace_id: _w, created_at: _c, updated_at: _u, next_run_at: _n, ...rest } = w;
    return put(`/workflows/${id}`, { ...rest, enabled: !w.enabled });
  });
  return (
    <View style={s.root}>
      <Header title="Workflows" />
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: bottom }]} refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.onSurface} />}>
        <Btn label="New workflow" icon="plus" onPress={() => router.push("/workflow/new")} testID="workflows-create-button" />
        {isLoading ? <Loading /> : error ? <ErrorView message={(error as Error).message} onRetry={refetch} /> : (data ?? []).length === 0 ? (
          <Empty icon="zap" title="No workflows yet" body="Chain agents into steps with conditions. Run on demand or on a schedule." testID="workflows-empty" />
        ) : data!.map((w) => (
          <Card key={w.id} style={{ gap: 8 }} onPress={() => router.push(`/workflow/${w.id}`)} testID={`workflow-card-${w.id}`}>
            <View style={s.row}>
              <Text style={[t.h3, { flex: 1 }]}>{w.name}</Text>
              <Switch testID={`workflow-toggle-${w.id}`} value={w.enabled} onValueChange={() => toggle.mutate(w, { onError: (e) => toast.show(e.message, "error") })}
                trackColor={{ true: colors.brandPrimary, false: colors.borderStrong }} thumbColor={colors.surfaceSecondary} />
            </View>
            <View style={s.row}>
              <Pill label={`${w.steps.length} steps`} t="neutral" />
              <Pill label={w.trigger.type === "interval" ? `Every ${w.trigger.every_minutes} min` : "Manual"} t="info" />
              {!w.enabled && <Pill label="Disabled" t="warning" />}
            </View>
          </Card>
        ))}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 20, gap: 12, maxWidth: 800, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
}));
