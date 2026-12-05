/** What the ☰ menu needs to know: is sync in trouble, and a short reason. */
import { useAuth } from '@/features/auth/provider';
import { useSync } from '@/features/sync/provider';

export function useSyncProblem(): string | null {
  const { status } = useAuth();
  const sync = useSync();
  if (status === 'expired') return 'Сесія завершилась — увійдіть знову';
  if (sync.state === 'offline') return sync.pending ? `Офлайн, змін чекає: ${sync.pending}` : 'Немає зв’язку із сервером';
  if (sync.state === 'error') return 'Помилка синхронізації';
  return null;
}
