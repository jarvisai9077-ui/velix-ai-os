import { useRouter } from "expo-router";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { useQ } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { Btn, Card, Empty, ErrorView, Header, Loading, StatusPill, useBottomSpace, useText } from "@/src/ui";

export default function Projects() {
  const s = useStyles();
  const t = useText();
  const router = useRouter();
  const { colors } = useTheme();
  const bottom = useBottomSpace(false);
  const { data, isLoading, error, refetch, isRefetching } = useQ<any[]>("/projects");
  const tasks = useQ<any[]>("/tasks");
  return (
    <View style={s.root}>
      <Header title="Projects" />
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: bottom }]} refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.onSurface} />}>
        <Btn label="New project" icon="plus" onPress={() => router.push("/project/new")} testID="projects-create-button" />
        {isLoading ? <Loading /> : error ? <ErrorView message={(error as Error).message} onRetry={refetch} /> : (data ?? []).length === 0 ? (
          <Empty icon="folder" title="No projects yet" body="Group tasks, files, agents and teams around a goal." testID="projects-empty" />
        ) : data!.map((p) => {
          const pt = (tasks.data ?? []).filter((x) => x.project_id === p.id);
          const done = pt.filter((x) => x.status === "completed").length;
          return (
            <Card key={p.id} style={{ gap: 8 }} onPress={() => router.push(`/project/${p.id}`)} testID={`project-card-${p.id}`}>
              <View style={s.row}><Text style={[t.h3, { flex: 1 }]}>{p.name}</Text><StatusPill status={p.status} /></View>
              {!!p.description && <Text style={t.small} numberOfLines={2}>{p.description}</Text>}
              <View style={s.track}><View style={[s.fill, { width: `${pt.length ? (done / pt.length) * 100 : 0}%` }]} /></View>
              <Text style={t.small}>{done}/{pt.length} tasks done{p.deadline ? ` · due ${p.deadline}` : ""}</Text>
            </Card>
          );
        })}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 20, gap: 12, maxWidth: 800, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  track: { height: 5, borderRadius: 3, backgroundColor: c.surfaceTertiary, overflow: "hidden" },
  fill: { height: 5, backgroundColor: c.brandPrimary },
}));
