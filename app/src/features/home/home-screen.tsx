/**
 * The main (and only top-level) screen: header with logo and ☰ menu, calendar, the day's
 * calories and Б/Ж/В, meals, and the pinned input for text or voice.
 */
import { Redirect, router } from 'expo-router';
import { useRef, useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, View, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/features/auth/provider';
import { dailyGoal, goalOn, totals } from '@/shared/domain/calc';
import { useToday } from '@/shared/lib/use-today';
import type { Meal } from '@/shared/domain/types';
import { entriesForDay, goals } from '@/shared/db/queries';
import { ChatPanel } from '@/features/chat/chat-panel';
import { useChat } from '@/features/chat/use-chat';
import { MAX_SECONDS, useVoice } from '@/features/chat/use-voice';
import { Calendar } from './calendar';
import { DaySummary } from './day-summary';
import { AddMenu } from './add-menu';
import { HeaderMenu } from './header-menu';
import { INPUT_BAR_HEIGHT, InputBar, inputBarBottom, useKeyboardHeight } from './input-bar';
import { MealList } from './meal-list';
import { headerHeight, SideMenu } from './side-menu';
import { useData } from '@/shared/db/hooks';
import { Backdrop, Card, KEYBOARD_DISMISS } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';
import { useStrings } from '@/shared/i18n';

/** The saved session was refused: data stays here, sync waits for a new sign-in. */
function SessionExpired() {
  const t = useTheme();
  const s = useStrings();
  return (
    <Pressable
      onPress={() => router.push('/login')}
      accessibilityRole="button"
      style={[styles.banner, { backgroundColor: t.accentSoft }]}>
      <Text style={{ color: t.text, fontWeight: '600' }}>{s.home.sessionEnded}</Text>
      <Text style={{ color: t.muted }}>{s.home.sessionHint}</Text>
    </Pressable>
  );
}

export default function Home() {
  const t = useTheme();
  const s = useStrings();
  const { status } = useAuth();
  const insets = useSafeAreaInsets();
  const today = useToday();
  const [day, setDay] = useState(today);
  // A new day began while the app was open or in the background: follow it, unless another
  // day was picked on purpose.
  const [seenToday, setSeenToday] = useState(today);
  if (today !== seenToday) {
    setSeenToday(today);
    if (day === seenToday) setDay(today);
  }
  const [menuOpen, setMenuOpen] = useState(false);
  const [text, setText] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const input = useRef<TextInputInstance>(null);
  const keyboard = useKeyboardHeight();
  const chat = useChat(day);
  // Text that came from speech is logged as voice, even after the user corrects it.
  const spoken = useRef(false);
  const voice = useVoice(async (uri) => {
    const said = await chat.transcribe(uri);
    if (said) {
      setText((typed) => (typed.trim() ? `${typed.trim()} ${said}` : said));
      spoken.current = true;
    }
  });
  const [addOpen, setAddOpen] = useState(false);
  // A food that arrived from the scanner or a product card opens the chat by itself; the
  // history alone does not (it is kept, and shown when the chat is opened).
  const [seenArrived, setSeenArrived] = useState(chat.arrived);
  if (chat.arrived !== seenArrived) {
    setSeenArrived(chat.arrived);
    setChatOpen(true);
  }
  const showChat = chatOpen;
  // The bar's full height, so the chat's last message stays above it.
  const [measuredBar, setMeasuredBar] = useState(0);
  const barHeight = Math.max(measuredBar, 62 + inputBarBottom(keyboard, showChat, insets.bottom));

  const entries = useData((d) => entriesForDay(d, day), [day]) ?? [];
  const allGoals = useData(goals, []);
  const goal = dailyGoal(allGoals ?? [], day);
  // While the default 2000 kcal is in force, point to the personal norm in Settings.
  const noOwnGoal = allGoals !== undefined && goalOn(allGoals, today) === null;

  if (status === 'loading') return null;
  if (status === 'signed_out') return <Redirect href="/login" />;

  const add = (meal?: Meal) => {
    chat.start(meal);
    setChatOpen(true);
    input.current?.focus();
  };
  const send = () => {
    const said = text;
    setText('');
    void chat.send(said, spoken.current ? 'voice' : 'manual');
    spoken.current = false;
  };
  /** «Виправити» on my message: its text back into the field; sending replaces the answer. */
  const edit = (id: string, said: string) => {
    chat.setEditing(id);
    setText(said);
    spoken.current = false;
    input.current?.focus();
  };
  const close = () => {
    Keyboard.dismiss();
    setChatOpen(false);
    setText('');
    spoken.current = false;
    void voice.cancel();
    chat.start();
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Backdrop />
      <HeaderMenu open={menuOpen} onToggle={() => setMenuOpen((o) => !o)} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[styles.content, { paddingBottom: INPUT_BAR_HEIGHT + 48 }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={KEYBOARD_DISMISS}>
        {status === 'expired' ? <SessionExpired /> : null}
        <Calendar day={day} today={today} onChange={setDay} />
        <Card style={styles.card}>
          <DaySummary total={totals(entries)} goal={goal} />
          {noOwnGoal ? (
            <Pressable onPress={() => router.push('/settings')} accessibilityRole="link" hitSlop={8} style={styles.hint}>
              <Text style={{ color: t.accent, fontWeight: '600' }}>{s.home.calcNorm}</Text>
            </Pressable>
          ) : null}
        </Card>
        <MealList day={day} entries={entries} onAdd={add} />
      </ScrollView>
      <ChatPanel
        chat={chat}
        open={showChat}
        top={headerHeight(insets.top) + 8}
        bottom={keyboard + 8}
        footer={barHeight - 8}
        onClose={close}
        onEdit={edit}
      />
      <InputBar
        value={text}
        onChangeText={setText}
        onSend={send}
        onFocus={() => {
          setAddOpen(false);
          setChatOpen(true);
        }}
        onMenu={() => {
          Keyboard.dismiss();
          setAddOpen((o) => !o);
        }}
        menuOpen={addOpen}
        voice={{ ...voice, max: MAX_SECONDS, done: () => void voice.done(), cancel: () => void voice.cancel() }}
        keyboard={keyboard}
        embedded={showChat}
        inputRef={input}
        onHeight={setMeasuredBar}
      />
      <AddMenu
        open={addOpen}
        bottom={keyboard + barHeight + 4}
        right={showChat ? 20 : 16}
        onClose={() => setAddOpen(false)}
        // Speech is recognised on the server: without one, the keyboard's own dictation is left.
        onVoice={
          status === 'local'
            ? undefined
            : () => {
                setChatOpen(true);
                void voice.start();
              }
        }
        onManual={() => router.push({ pathname: '/add', params: { meal: chat.meal, day } })}
      />
      <SideMenu open={menuOpen} onClose={() => setMenuOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 4, gap: 16 },
  card: { borderRadius: 20, padding: 20, gap: 12 },
  banner: { borderRadius: 14, padding: 14, gap: 2 },
  hint: { minHeight: 44, justifyContent: 'center', alignSelf: 'center' },
});
