import Constants from 'expo-constants';
import { router } from 'expo-router';
import { Alert, Platform, Text } from 'react-native';

import { useAuth } from '@/features/auth/provider';
import { SERVER_URL } from '@/features/auth/storage';
import { useDraft } from '@/shared/lib/draft';
import { GoalForm } from './goal-form';
import { ProfileForm } from './profile-form';
import { useSync } from '@/features/sync/provider';
import { Button, Card, Label, Screen, SectionHeader, Segmented } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';
import { THEME_LABEL, useThemePreference, type ThemePreference } from '@/shared/ui/theme-preference';

const THEME_OPTIONS = (['light', 'dark', 'system'] as ThemePreference[]).map((value) => ({ value, label: THEME_LABEL[value] }));

function ago(iso: string | null): string {
  if (!iso) return 'ще не синхронізовано';
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return min < 1 ? 'щойно' : min < 60 ? `${min} хв тому` : new Date(iso).toLocaleString('uk-UA');
}

function confirmSignOut(pending: number, signOut: () => Promise<void>) {
  const message = pending
    ? `${pending} змін ще не синхронізовано і буде втрачено. Усі дані буде видалено з телефона.`
    : 'Дані буде видалено з телефона. На сервері вони лишаться, після входу повернуться.';
  if (Platform.OS === 'web') {
    if (globalThis.confirm?.(`Вийти з акаунта?\n\n${message}`)) signOut();
    return;
  }
  Alert.alert('Вийти з акаунта?', message, [
    { text: 'Скасувати', style: 'cancel' },
    { text: 'Вийти', style: 'destructive', onPress: () => signOut() },
  ]);
}

export default function Settings() {
  const t = useTheme();
  const auth = useAuth();
  const sync = useSync();
  const draft = useDraft();
  const [theme, chooseTheme] = useThemePreference();
  const status = {
    signed_out: `Не синхронізується: увійдіть в акаунт. Змін чекають: ${sync.pending}`,
    idle: sync.pending ? `Чекають синхронізації: ${sync.pending}` : `Синхронізовано ${ago(sync.lastSyncAt)}`,
    syncing: 'Синхронізація…',
    offline: `Офлайн. Змін чекають: ${sync.pending}`,
    error: sync.message ?? 'Помилка синхронізації',
  }[sync.state];

  return (
    <Screen edges={['bottom']}>
      <ProfileForm />
      <GoalForm />

      <SectionHeader>Тема</SectionHeader>
      <Segmented value={theme} options={THEME_OPTIONS} onChange={chooseTheme} />

      <SectionHeader>Акаунт</SectionHeader>
      <Card>
        <Text style={{ color: t.text }}>
          {auth.account ? `Ви увійшли як ${auth.account.username}` : 'Ви не увійшли'}
        </Text>
        {auth.status === 'expired' ? (
          <>
            <Label muted>Сесія завершилась. Дані на телефоні збережені.</Label>
            <Button title="Увійти знову" onPress={() => router.push('/login')} />
          </>
        ) : null}
        <Button
          title="Вийти"
          kind="secondary"
          onPress={() =>
            confirmSignOut(sync.pending, async () => {
              await auth.signOut();
              draft.clear();
              router.dismissTo('/'); // the main screen sends a signed-out user to the login
            })
          }
        />
      </Card>

      <SectionHeader>Синхронізація</SectionHeader>
      <Card>
        <Text style={{ color: sync.state === 'error' ? t.danger : t.text }}>{status}</Text>
        {sync.lastResult?.errors.slice(0, 3).map((e) => (
          <Label muted key={`${e.table}/${e.id}`}>
            {e.table}: {e.detail}
          </Label>
        ))}
        <Button title="Синхронізувати зараз" kind="secondary" onPress={sync.syncNow} disabled={!sync.api || sync.state === 'syncing'} />
        <Label muted>Сервер: {SERVER_URL || 'не задано'}</Label>
      </Card>

      <SectionHeader>Про застосунок</SectionHeader>
      <Card>
        <Label>Версія {Constants.expoConfig?.version ?? '—'}</Label>
        <Label muted>Довідник продуктів: Open Food Facts, ліцензія ODbL. Калорії рахує застосунок, не AI.</Label>
      </Card>
    </Screen>
  );
}
