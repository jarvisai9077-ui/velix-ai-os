import { useRouter } from "expo-router";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { useQ } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { Btn, Card, Empty, ErrorView, Header, IconTile, Loading, Pill, useBottomSpace, useText } from "@/src/ui";

export default function Teams() {
  const s = useStyles();
  const t = useText();
  const router = useRouter();
  const { colors } = useTheme();
  const bottom = useBottomSpace(false);
  const { data, isLoading, error, refetch, isRefetching } = useQ<any[]>("/teams");
  const agents = useQ<any[]>("/agents");
  const name = (id: string) => agents.data?.find((a) => a.id === id)?.name ?? "Removed agent";
  return (
    <View style={s.root}>
      <Header title="Agent Teams" />
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: bottom }]} refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.onSurface} />}>
        <Btn label="Create team" icon="plus" onPress={() => router.push("/team/new")} testID="teams-create-button" />
        {isLoading ? <Loading /> : error ? <ErrorView message={(error as Error).message} onRetry={refetch} /> : (data ?? []).length === 0 ? (
          <Empty icon="users" title="No teams yet" body="Combine agents, e.g. Research → Content → SEO, and let a leader merge their outputs." testID="teams-empty" />
        ) : data!.map((tm) => (
          <Card key={tm.id} style={{ gap: 8 }} onPress={() => router.push(`/team/${tm.id}`)} testID={`team-card-${tm.id}`}>
            <View style={s.row}><IconTile icon="users" size={36} /><View style={{ flex: 1 }}><Text style={t.h3}>{tm.name}</Text><Text style={t.small} numberOfLines={1}>{tm.description || `${tm.members.length} agents`}</Text></View></View>
            <View style={s.wrap}>
              {tm.members.map((m: any, i: number) => <Pill key={m.agent_id + i} label={`${i + 1}. ${name(m.agent_id)}${tm.leader_agent_id === m.agent_id ? " ★" : ""}`} t={tm.leader_agent_id === m.agent_id ? "info" : "neutral"} />)}
            </View>
          </Card>
        ))}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  root: { flex: 1 },
  content: { padding: 20, gap: 12, maxWidth: 800, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
}));
