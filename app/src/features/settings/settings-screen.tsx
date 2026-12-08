import Constants from 'expo-constants';
import { router } from 'expo-router';
import { Alert, Platform, Text } from 'react-native';

import { useAuth } from '@/features/auth/provider';
import { SERVER_URL } from '@/features/auth/storage';
import { useDraft } from '@/shared/lib/draft';
import { GoalForm } from './goal-form';
import { IconPicker } from './icon-picker';
import { ProfileForm } from './profile-form';
import { useSync } from '@/features/sync/provider';
import { Button, Card, Label, Screen, SectionHeader, Segmented } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';
import { useThemePreference, type ThemePreference } from '@/shared/ui/theme-preference';
import { LANG_NAME, locale, strings, useStrings, type Lang } from '@/shared/i18n';
import { useLanguagePreference } from '@/shared/i18n/language';

const THEMES: ThemePreference[] = ['light', 'dark', 'system'];
const LANGS: Lang[] = ['uk', 'en'];

function ago(iso: string | null): string {
  const s = strings().settings;
  if (!iso) return s.notSynced;
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return min < 1 ? s.justNow : min < 60 ? s.minAgo(min) : new Date(iso).toLocaleString(locale());
}

function confirmSignOut(pending: number, signOut: () => Promise<void>) {
  const s = strings();
  const message = pending ? s.settings.signOutLosing(pending) : s.settings.signOutSafe;
  if (Platform.OS === 'web') {
    if (globalThis.confirm?.(`${s.settings.signOutTitle}\n\n${message}`)) signOut();
    return;
  }
  Alert.alert(s.settings.signOutTitle, message, [
    { text: s.common.cancel, style: 'cancel' },
    { text: s.settings.signOut, style: 'destructive', onPress: () => signOut() },
  ]);
}

export default function Settings() {
  const t = useTheme();
  const auth = useAuth();
  const sync = useSync();
  const draft = useDraft();
  const [theme, chooseTheme] = useThemePreference();
  const [lang, chooseLang] = useLanguagePreference();
  const s = useStrings();
  const ss = s.settings;
  const status = {
    signed_out: ss.signedOut(sync.pending),
    local: ss.local,
    idle: sync.pending ? ss.waiting(sync.pending) : ss.synced(ago(sync.lastSyncAt)),
    syncing: ss.syncing,
    offline: ss.offline(sync.pending),
    error: sync.message ?? ss.syncError,
  }[sync.state];

  return (
    <Screen edges={['bottom']}>
      <ProfileForm />
      <GoalForm />

      <SectionHeader>{ss.language}</SectionHeader>
      <Segmented value={lang} options={LANGS.map((value) => ({ value, label: LANG_NAME[value] }))} onChange={chooseLang} />

      <SectionHeader>{ss.theme}</SectionHeader>
      <Segmented value={theme} options={THEMES.map((value) => ({ value, label: s.theme[value] }))} onChange={chooseTheme} />

      <IconPicker />

      <SectionHeader>{ss.account}</SectionHeader>
      {auth.status === 'local' ? (
        <Card>
          <Text style={{ color: t.text }}>{ss.local}</Text>
          <Label muted>{ss.localHint}</Label>
          {SERVER_URL ? <Button title={ss.connectServer} onPress={() => router.push('/login')} /> : null}
        </Card>
      ) : (
        <>
          <Card>
            <Text style={{ color: t.text }}>
              {auth.account ? ss.signedInAs(auth.account.username) : ss.notSignedIn}
            </Text>
            {auth.status === 'expired' ? (
              <>
                <Label muted>{ss.sessionEnded}</Label>
                <Button title={ss.signInAgain} onPress={() => router.push('/login')} />
              </>
            ) : null}
            <Button
              title={ss.signOut}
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

          <SectionHeader>{ss.sync}</SectionHeader>
          <Card>
            <Text style={{ color: sync.state === 'error' ? t.danger : t.text }}>{status}</Text>
            {sync.lastResult?.errors.slice(0, 3).map((e) => (
              <Label muted key={`${e.table}/${e.id}`}>
                {e.table}: {e.detail}
              </Label>
            ))}
            <Button title={ss.syncNow} kind="secondary" onPress={sync.syncNow} disabled={!sync.api || sync.state === 'syncing'} />
            <Label muted>{s.common.server(SERVER_URL || ss.notSet)}</Label>
          </Card>
        </>
      )}

      <SectionHeader>{ss.about}</SectionHeader>
      <Card>
        <Label>{ss.version(Constants.expoConfig?.version ?? '—')}</Label>
        <Label muted>{ss.credits}</Label>
      </Card>
    </Screen>
  );
}
