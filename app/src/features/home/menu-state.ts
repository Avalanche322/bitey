/** What the ☰ menu needs to know: is sync in trouble, and a short reason. */
import { useAuth } from '@/features/auth/provider';
import { useSync } from '@/features/sync/provider';
import { useStrings } from '@/shared/i18n';

export function useSyncProblem(): string | null {
  const { status } = useAuth();
  const sync = useSync();
  const s = useStrings().menuState;
  if (status === 'expired') return s.expired;
  if (sync.state === 'offline') return sync.pending ? s.offlinePending(sync.pending) : s.noServer;
  if (sync.state === 'error') return s.syncError;
  return null;
}
