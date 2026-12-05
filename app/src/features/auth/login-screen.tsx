/** Sign in or create an account (docs/adr/0007-accounts-and-auth.md). */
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

const USERNAME = /^[a-z0-9._-]{3,32}$/;
const MIN_PASSWORD = 4; // same as the server (ADR 0007)

function confirm(title: string, message: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(globalThis.confirm?.(`${title}\n\n${message}`) ?? false);
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: 'Скасувати', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Продовжити', style: 'destructive', onPress: () => resolve(true) },
    ]),
  );
}

export default function Login() {
  const t = useTheme();
  const auth = useAuth();
  const pending = useData(countDirty, []) ?? 0;
  const [mode, setMode] = useState<SignInMode>('login');
  const [username, setUsername] = useState(auth.account?.username ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const name = username.trim().toLowerCase();
  const problem =
    mode === 'register' && name && !USERNAME.test(name)
      ? 'Логін: 3–32 символи, латинські літери, цифри, крапка, дефіс, підкреслення'
      : mode === 'register' && password && password.length < MIN_PASSWORD
        ? `Пароль: щонайменше ${MIN_PASSWORD} символи`
        : null;

  const submit = async () => {
    // The phone keeps one user's data: another account starts from an empty phone.
    if (isOtherUser(auth.account?.username, name)) {
      const ok = await confirm(
        'Інший акаунт',
        `Дані «${auth.account!.username}» буде видалено з телефона` +
          (pending ? `, разом з ${pending} незасинхронізованими змінами.` : '. На сервері вони лишаться.'),
      );
      if (!ok) return;
    }
    setBusy(true);
    setError(null);
    try {
      await auth.signIn(mode, name, password);
      router.replace('/');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <View style={{ alignItems: 'center', paddingTop: 8 }}>
        <Logo size={96} />
      </View>
      <Title>{auth.status === 'expired' ? 'Увійдіть знову' : 'Bitey'}</Title>
      {auth.status === 'expired' ? (
        <Label>Сесія завершилась. Записи на телефоні збережені й синхронізуються після входу.</Label>
      ) : (
        <Label>Увійдіть або створіть акаунт. Потрібен зв&apos;язок із сервером, далі застосунок працює й офлайн.</Label>
      )}
      <Card>
        <Segmented
          value={mode}
          onChange={(v) => {
            setMode(v);
            setError(null);
          }}
          options={[
            { value: 'login', label: 'Вхід' },
            { value: 'register', label: 'Реєстрація' },
          ]}
        />
        <Field
          label="Логін"
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          textContentType="username"
        />
        <Field
          label="Пароль"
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
          title={busy ? 'Зачекайте…' : mode === 'login' ? 'Увійти' : 'Створити акаунт'}
          onPress={submit}
          disabled={busy || !name || !password || !!problem}
        />
        {error ? <Text style={{ color: t.danger }}>{error}</Text> : null}
      </Card>
      {auth.status === 'expired' ? <Button title="Пізніше" kind="plain" onPress={() => router.back()} /> : null}
      <Label muted>Сервер: {SERVER_URL || 'не задано (EXPO_PUBLIC_SERVER_URL у app/.env)'}</Label>
    </Screen>
  );
}
