import { Redirect } from 'expo-router';

import { useAuth } from '@/auth/provider';
import { getMeta } from '@/db/repo';
import { AppTabs } from '@/features/app-tabs';
import { useData } from '@/features/hooks';
import { ONBOARDED_KEY } from '@/features/onboarding';

/** First launch: sign in → profile and goal → the app. An expired session does not block it. */
export default function TabsLayout() {
  const { status } = useAuth();
  const onboarded = useData((db) => getMeta(db, ONBOARDED_KEY), [status]);
  if (status === 'loading' || onboarded === undefined) return null;
  if (status === 'signed_out') return <Redirect href="/login" />;
  if (onboarded === null) return <Redirect href="/onboarding" />;
  return <AppTabs />;
}
