import Feather from "@react-native-vector-icons/feather";
import * as DocumentPicker from "expo-document-picker";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Linking, Platform, RefreshControl, ScrollView, Text, View } from "react-native";

import { api, BASE, del, getToken, post, put, useM, useQ } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Btn, Card, Empty, ErrorView, Field, Header, IconName, Loading, Options, RoundBtn, Sheet, TextTabs, timeAgo, useBottomSpace, useText } from "@/src/ui";
import { uploadForm } from "@/src/utils/upload";
import { useQueryClient } from "@tanstack/react-query";

const icon = (ct: string): IconName => (ct.startsWith("image/") ? "image" : ct === "application/pdf" ? "file-text" : ct.startsWith("video/") ? "film" : ct.startsWith("text/") ? "align-left" : "file");
const size = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

export default function Files() {
  const { project_id } = useLocalSearchParams<{ project_id?: string }>();
  const s = useStyles();
  const t = useText();
  const toast = useToast();
  const qc = useQueryClient();
  const { colors } = useTheme();
  const bottom = useBottomSpace(false);
  const files = useQ<any[]>("/files");
  const folders = useQ<any[]>("/folders");
  const projects = useQ<any[]>("/projects");
  const [folder, setFolder] = useState("all");
  const [uploading, setUploading] = useState(false);
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const [sel, setSel] = useState<any>(null);
  const createFolder = useM((name: string) => post("/folders", { name }));
  const move = useM((v: { id: string; folder_id: string | null; project_id: string | null }) => put(`/files/${v.id}`, { folder_id: v.folder_id, project_id: v.project_id }));
  const remove = useM((fid: string) => del(`/files/${fid}`));

  const list = (files.data ?? []).filter((f) => (folder === "all" || f.folder_id === folder) && (!project_id || f.project_id === project_id));

  const pick = async () => {
    const res = await DocumentPicker.getDocumentAsync({ multiple: false, copyToCacheDirectory: true });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    if (a.size && a.size > 20 * 1024 * 1024) return toast.show("File is larger than 20 MB", "error");
    setUploading(true);
    try {
      const token = await getToken();
      const r = await uploadForm(`${BASE}/api/files/upload`, {
        headers: { Authorization: `Bearer ${token}` },
        fields: { folder_id: folder === "all" ? "" : folder, project_id: project_id ?? "" },
        files: { file: { uri: a.uri, name: a.name, mimeType: a.mimeType ?? undefined } },
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.detail ?? `Upload failed (${r.status})`);
      toast.show(`${a.name} uploaded`, "success");
      qc.invalidateQueries();
    } catch (e: any) {
      toast.show(e.message ?? "Upload failed", "error");
    } finally {
      setUploading(false);
    }
  };

  const open = async (f: any) => {
    try {
      const l = await api<{ path: string }>(`/files/${f.id}/link`);
      const url = `${BASE}${l.path}`;
      if (Platform.OS === "web") window.open(url, "_blank");
      else await Linking.openURL(url);
    } catch (e: any) {
      toast.show(e.message, "error");
    }
  };

  return (
    <View style={s.root}>
      <Header title={project_id ? "Project files" : "Files"} right={<RoundBtn icon="folder-plus" testID="files-new-folder-button" onPress={() => setNewFolder("")} />} />
      <TextTabs testIDPrefix="files-folder" value={folder} onChange={setFolder} items={[{ key: "all", label: "All files" }, ...(folders.data ?? []).map((f) => ({ key: f.id, label: f.name }))]} />
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: bottom }]} refreshControl={<RefreshControl refreshing={files.isRefetching} onRefresh={files.refetch} tintColor={colors.onSurface} />}>
        <Btn label={uploading ? "Uploading…" : "Upload file"} icon="upload" loading={uploading} onPress={pick} testID="files-upload-button" />
        <Text style={t.small}>Pick any document, image, PDF or video (max 20 MB). VELIX only reads the file you choose; no storage permission is needed.</Text>
        {files.isLoading ? <Loading /> : files.error ? <ErrorView message={(files.error as Error).message} onRetry={files.refetch} /> : list.length === 0 ? (
          <Empty icon="file" title="No files here" body="Uploaded files can be attached to chats, used as agent knowledge and linked to projects." testID="files-empty" />
        ) : list.map((f) => (
          <Card key={f.id} style={s.row} onPress={() => setSel(f)} testID={`file-row-${f.id}`}>
            <View style={s.ic}><Feather name={icon(f.content_type)} size={18} color={colors.onSurface} /></View>
            <View style={{ flex: 1 }}>
              <Text style={t.body} numberOfLines={1}>{f.original_filename}</Text>
              <Text style={t.small}>{size(f.size)} · {timeAgo(f.created_at)}{f.project_id ? " · project" : ""}</Text>
            </View>
            <RoundBtn icon="download" testID={`file-open-${f.id}`} onPress={() => open(f)} />
          </Card>
        ))}
      </ScrollView>

      <Sheet visible={newFolder !== null} onClose={() => setNewFolder(null)} title="New folder">
        <Field value={newFolder ?? ""} onChangeText={setNewFolder} placeholder="Folder name" testID="files-folder-name-input" />
        <Btn label="Create folder" loading={createFolder.isPending} disabled={!newFolder?.trim()} testID="files-folder-create"
          onPress={() => createFolder.mutate(newFolder!.trim(), { onSuccess: (r: any) => { setNewFolder(null); setFolder(r.id); }, onError: (e) => toast.show(e.message, "error") })} />
      </Sheet>
      <Sheet visible={!!sel} onClose={() => setSel(null)} title={sel?.original_filename ?? ""}>
        {sel && <>
          <Btn variant="light" icon="external-link" label="Open / download" onPress={() => open(sel)} testID="file-sheet-open" />
          <Text style={t.label}>Folder</Text>
          <Options testIDPrefix="file-move-folder" items={[{ key: "none", label: "No folder" }, ...(folders.data ?? []).map((f) => ({ key: f.id, label: f.name }))]}
            selected={[sel.folder_id ?? "none"]} onToggle={(k) => { const v = k === "none" ? null : k; setSel({ ...sel, folder_id: v }); move.mutate({ id: sel.id, folder_id: v, project_id: sel.project_id }); }} />
          <Text style={t.label}>Project</Text>
          <Options testIDPrefix="file-move-project" items={[{ key: "none", label: "No project" }, ...(projects.data ?? []).map((p) => ({ key: p.id, label: p.name }))]}
            selected={[sel.project_id ?? "none"]} onToggle={(k) => { const v = k === "none" ? null : k; setSel({ ...sel, project_id: v }); move.mutate({ id: sel.id, folder_id: sel.folder_id, project_id: v }); }} />
          <Btn variant="danger" icon="trash-2" label="Delete file" loading={remove.isPending} testID="file-sheet-delete"
            onPress={() => remove.mutate(sel.id, { onSuccess: () => { toast.show("File deleted"); setSel(null); }, onError: (e) => toast.show(e.message, "error") })} />
        </>}
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: 20, paddingTop: 4, gap: 10, maxWidth: 800, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
  ic: { width: 40, height: 40, borderRadius: 10, backgroundColor: c.surface, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: c.border },
}));
