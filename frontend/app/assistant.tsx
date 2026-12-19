import Feather from "@react-native-vector-icons/feather";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { FlatList, Pressable, Text, TextInput, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, del, post, useQ } from "@/src/api";
import { streamPost } from "@/src/sse";
import { F, makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Btn, Card, Empty, Header, MD, Options, RoundBtn, Sheet, timeAgo, useText } from "@/src/ui";
import { tog } from "@/src/util";

type Msg = { id: string; role: "user" | "assistant"; content: string; display?: string; attachments?: string[] };

export default function Assistant() {
  const s = useStyles();
  const t = useText();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const convs = useQ<any[]>("/conversations");
  const files = useQ<any[]>("/files");
  const [cid, setCid] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [attach, setAttach] = useState<string[]>([]);
  const listRef = useRef<FlatList>(null);

  const autoSelected = useRef(false);
  useEffect(() => {
    if (!autoSelected.current && convs.data) {
      autoSelected.current = true;
      if (convs.data.length) setCid(convs.data[0].id);
    }
  }, [convs.data]);
  const skipLoad = useRef<string | null>(null);
  const show = toast.show;
  useEffect(() => {
    if (cid && skipLoad.current === cid) return;
    if (cid) api<Msg[]>(`/conversations/${cid}/messages`).then(setMsgs).catch((e) => show(e.message, "error"));
    else setMsgs([]);
  }, [cid, show]);

  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    let id = cid;
    try {
      if (!id) {
        const c = await post("/conversations");
        id = c.id;
        skipLoad.current = c.id;
        setCid(c.id);
      }
    } catch (e: any) {
      setBusy(false);
      return toast.show(e.message, "error");
    }
    const names = (files.data ?? []).filter((f) => attach.includes(f.id)).map((f) => f.original_filename);
    setMsgs((m) => [...m, { id: `u${Date.now()}`, role: "user", content: body, display: body, attachments: names }, { id: `a${Date.now()}`, role: "assistant", content: "" }]);
    setText("");
    const fileIds = attach;
    setAttach([]);
    streamPost(`/conversations/${id}/messages`, { text: body, file_ids: fileIds }, {
      delta: (d) => setMsgs((m) => { const c = [...m]; c[c.length - 1] = { ...c[c.length - 1], content: c[c.length - 1].content + d }; return c; }),
      error: (e) => { toast.show(e, "error"); setMsgs((m) => { const c = [...m]; if (!c[c.length - 1].content) c[c.length - 1] = { ...c[c.length - 1], content: `⚠ ${e}` }; return c; }); },
      done: () => { setBusy(false); qc.invalidateQueries({ queryKey: ["/conversations"] }); },
    });
  };

  const newChat = () => { skipLoad.current = null; setCid(null); setMsgs([]); setListOpen(false); };

  return (
    <View style={s.root}>
      <Header title="AI Assistant" right={<>
        <RoundBtn icon="plus" testID="assistant-new-chat" onPress={newChat} />
        <RoundBtn icon="list" testID="assistant-history-button" onPress={() => setListOpen(true)} />
      </>} />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <FlatList
          ref={listRef}
          data={msgs}
          keyExtractor={(m) => m.id}
          contentContainerStyle={s.list}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Empty icon="message-circle" title="Ask VELIX anything" body="I can explain, plan and break down tasks. Tap “Run as task” under a reply to execute it with your agents and connected tools." testID="assistant-empty" />}
          renderItem={({ item, index }) => item.role === "user" ? (
            <View style={s.userBubble} testID={`assistant-msg-user-${index}`}>
              <Text style={s.userText}>{item.display ?? item.content}</Text>
              {!!item.attachments?.length && <Text style={s.userAttach}><Feather name="paperclip" size={11} /> {item.attachments.join(", ")}</Text>}
            </View>
          ) : (
            <View style={s.botWrap} testID={`assistant-msg-bot-${index}`}>
              <Card style={s.botBubble}><MD text={item.content || "…"} /></Card>
              {!!item.content && index > 0 && msgs[index - 1]?.role === "user" && !(busy && index === msgs.length - 1) && (
                <Pressable testID={`assistant-run-as-task-${index}`} style={s.runLink}
                  onPress={() => router.push({ pathname: "/plan", params: { text: msgs[index - 1].display ?? msgs[index - 1].content } })}>
                  <Feather name="play-circle" size={14} color={colors.onSurface} /><Text style={s.runText}>Run as task</Text>
                </Pressable>
              )}
            </View>
          )}
        />
        <View style={[s.inputBar, { paddingBottom: insets.bottom + 10 }]}>
          {attach.length > 0 && <Text style={[t.small, { marginBottom: 6 }]}><Feather name="paperclip" size={11} /> {attach.length} file(s) attached</Text>}
          <View style={s.inputRow}>
            <RoundBtn icon="paperclip" testID="assistant-attach-button" onPress={() => setAttachOpen(true)} />
            <TextInput testID="assistant-input" value={text} onChangeText={setText} placeholder="Message VELIX…" placeholderTextColor={colors.muted} style={s.input} multiline />
            <Pressable testID="assistant-send-button" onPress={send} disabled={busy || !text.trim()} style={[s.send, (busy || !text.trim()) && { opacity: 0.4 }]}>
              <Feather name={busy ? "loader" : "arrow-up"} size={18} color={colors.onBrandPrimary} />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>

      <Sheet visible={listOpen} onClose={() => setListOpen(false)} title="Conversations">
        <Btn label="New conversation" icon="plus" onPress={newChat} testID="assistant-sheet-new" />
        {(convs.data ?? []).map((c) => (
          <Card key={c.id} style={s.convRow} onPress={() => { skipLoad.current = null; setCid(c.id); setListOpen(false); }} testID={`assistant-conv-${c.id}`}>
            <View style={{ flex: 1 }}><Text style={t.body} numberOfLines={1}>{c.title}</Text><Text style={t.small}>{timeAgo(c.updated_at)}</Text></View>
            <RoundBtn icon="trash-2" testID={`assistant-conv-delete-${c.id}`} onPress={async () => {
              try { await del(`/conversations/${c.id}`); if (cid === c.id) newChat(); qc.invalidateQueries({ queryKey: ["/conversations"] }); } catch (e: any) { toast.show(e.message, "error"); }
            }} />
          </Card>
        ))}
      </Sheet>
      <Sheet visible={attachOpen} onClose={() => setAttachOpen(false)} title="Attach files">
        {(files.data ?? []).length === 0 ? (
          <Empty icon="file" title="No files yet" body="Upload files in the Files section first." action="Open Files" onAction={() => { setAttachOpen(false); router.push("/files"); }} />
        ) : (
          <>
            <Options testIDPrefix="assistant-attach" items={files.data!.map((f) => ({ key: f.id, label: f.original_filename }))} selected={attach} onToggle={(k) => setAttach(tog(attach, k))} />
            <Text style={t.small}>Text files (txt, md, csv, json) are read by the AI. Images and PDFs are referenced by name in Step 1.</Text>
            <Btn label="Done" onPress={() => setAttachOpen(false)} testID="assistant-attach-done" />
          </>
        )}
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  list: { padding: 20, gap: 12, flexGrow: 1 },
  userBubble: { alignSelf: "flex-end", maxWidth: "85%", backgroundColor: c.brandPrimary, borderRadius: 18, borderBottomRightRadius: 6, paddingHorizontal: 14, paddingVertical: 10 },
  userText: { fontFamily: F.regular, fontSize: 14, color: c.onBrandPrimary, lineHeight: 20 },
  userAttach: { fontFamily: F.regular, fontSize: 11, color: c.onBrandPrimary, opacity: 0.8, marginTop: 4 },
  botWrap: { alignSelf: "flex-start", maxWidth: "92%", gap: 6 },
  botBubble: { borderBottomLeftRadius: 6, padding: 14 },
  runLink: { flexDirection: "row", alignItems: "center", gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 999, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, alignSelf: "flex-start" },
  runText: { fontFamily: F.medium, fontSize: 12, color: c.onSurface },
  inputBar: { paddingHorizontal: 16, paddingTop: 10, backgroundColor: c.surface, borderTopWidth: 1, borderTopColor: c.divider },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  input: { flex: 1, minHeight: 44, maxHeight: 120, borderRadius: 22, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10, fontFamily: F.regular, fontSize: 15, color: c.onSurface },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  convRow: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12 },
}));
