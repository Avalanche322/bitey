/** A tiny change counter: every local write bumps it and screens re-read their data. */
type Listener = () => void;

let version = 0;
const listeners = new Set<Listener>();

export function notifyChange(): void {
  version += 1;
  listeners.forEach((l) => l());
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getVersion(): number {
  return version;
}
