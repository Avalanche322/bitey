import threading
import time
from collections.abc import Callable


class TokenBucket:
    """Thread-safe token bucket: `per_minute` requests, refilled continuously.

    `try_acquire` never blocks: callers fall back to the cache instead of waiting, so a
    burst of searches can't stall the API or exceed Open Food Facts limits.
    """

    def __init__(self, per_minute: int, clock: Callable[[], float] = time.monotonic):
        self.capacity = float(per_minute)
        self.rate = per_minute / 60.0
        self._clock = clock
        self._tokens = self.capacity
        self._updated = clock()
        self._lock = threading.Lock()

    def try_acquire(self) -> bool:
        with self._lock:
            now = self._clock()
            self._tokens = min(self.capacity, self._tokens + (now - self._updated) * self.rate)
            self._updated = now
            if self._tokens >= 1:
                self._tokens -= 1
                return True
            return False
