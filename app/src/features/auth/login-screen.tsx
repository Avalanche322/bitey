/**
 * Sign in or create an account (docs/adr/0007-accounts-and-auth.md), or use the app without a
 * server. From the no-server mode the same screen connects a server later.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Text, View } from 'react-native';

import { useAuth } from './provider';
import { isOtherUser, type SignInMode } from './session';
import { SERVER_URL } from './storage';
import { countDirty } from '@/shared/db/repo';
import { Logo } from '@/shared/ui/logo';
import { useData } from '@/shared/db/hooks';
import { Button, Card, Field, Label, Screen, Segmented, Title } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';
import { strings, useStrings } from '@/shared/i18n';
import { ApiError } from '@/shared/api/client';

const USERNAME = /^[a-z0-9._-]{3,32}$/;
const MIN_PASSWORD = 4; // same as the server (ADR 0007)

/** The server's own words for the known cases, in the app's language. */
function authError(e: unknown): string {
  const s = strings().login;
  if (e instanceof ApiError) {
    if (e.status === 401) return s.wrongCredentials;
    if (e.status === 409) return s.taken;
    if (e.status === 403) return s.closed;
    if (e.status === 429) return s.tooMany;
  }
  return (e as Error).message;
}

function confirm(title: string, message: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(globalThis.confirm?.(`${title}\n\n${message}`) ?? false);
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: strings().common.cancel, style: 'cancel', onPress: () => resolve(false) },
      { text: strings().login.continue, style: 'destructive', onPress: () => resolve(true) },
    ]),
  );
}

export default function Login() {
  const t = useTheme();
  const s = useStrings();
  const sl = s.login;
  const auth = useAuth();
  const pending = useData(countDirty, []) ?? 0;
  const [mode, setMode] = useState<SignInMode>('login');
  const [username, setUsername] = useState(auth.account?.username ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const expired = auth.status === 'expired';
  const local = auth.status === 'local'; // connecting a server to what is on the phone

  const name = username.trim().toLowerCase();
  const problem =
    mode === 'register' && name && !USERNAME.test(name)
      ? sl.usernameRule
      : mode === 'register' && password && password.length < MIN_PASSWORD
        ? sl.passwordRule(MIN_PASSWORD)
        : null;

  const submit = async () => {
    // The phone keeps one user's data: another account starts from an empty phone.
    if (isOtherUser(auth.account?.username, name)) {
      const ok = await confirm(
        sl.otherAccount,
        sl.otherAccountBody(auth.account!.username, pending),
      );
      if (!ok) return;
    }
    setBusy(true);
    setError(null);
    try {
      await auth.signIn(mode, name, password);
      router.replace('/');
    } catch (e) {
      setError(authError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <View style={{ alignItems: 'center', paddingTop: 8 }}>
        <Logo size={96} />
      </View>
      <Title>{expired ? sl.signInAgain : local ? sl.connectTitle : 'Bitey'}</Title>
      <Label>{expired ? sl.expired : local ? sl.connectIntro : SERVER_URL ? sl.intro : sl.noServerBuild}</Label>
      {SERVER_URL ? (
        <Card>
          <Segmented
            value={mode}
            onChange={(v) => {
              setMode(v);
              setError(null);
            }}
            options={[
              { value: 'login', label: sl.login },
              { value: 'register', label: sl.register },
            ]}
          />
          <Field
            label={sl.username}
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
          />
          <Field
            label={sl.password}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            textContentType={mode === 'login' ? 'password' : 'newPassword'}
            onSubmitEditing={submit}
          />
          {problem ? <Label muted>{problem}</Label> : null}
          <Button
            title={busy ? sl.wait : mode === 'login' ? sl.signIn : sl.create}
            onPress={submit}
            disabled={busy || !name || !password || !!problem}
          />
          {error ? <Text style={{ color: t.danger }}>{error}</Text> : null}
        </Card>
      ) : null}
      {expired || local ? <Button title={sl.later} kind="plain" onPress={() => router.back()} /> : null}
      {auth.status === 'signed_out' ? (
        <Card>
          <Button
            title={sl.withoutServer}
            kind={SERVER_URL ? 'secondary' : 'primary'}
            onPress={async () => {
              await auth.goWithoutServer();
              router.replace('/');
            }}
          />
          <Label muted>{sl.withoutServerHint}</Label>
        </Card>
      ) : null}
      {SERVER_URL ? <Label muted>{s.common.server(SERVER_URL)}</Label> : null}
    </Screen>
  );
}
