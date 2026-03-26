/**
 * Auto-retry logic for recoverable LLM errors.
 */

const RETRYABLE_ERROR_PATTERN =
  /overloaded|rate.?limit|too many requests|429|500|502|503|504|service.?unavailable|server error|internal error|connection.?error|connection.?refused|fetch failed|reset before headers/i;

const CONTEXT_OVERFLOW_PATTERN =
  /context.?(window|length|limit|overflow)|too.?many.?tokens|maximum.?context/i;

/**
 * Check if an error is retryable (transient LLM errors).
 * Context overflow errors are NOT retryable (handled by compaction).
 */
export function isRetryableError(error: unknown): boolean {
  if (!error) return false;
  const message = error instanceof Error ? error.message : String(error);

  // Context overflow is NOT retryable - handled by compaction
  if (CONTEXT_OVERFLOW_PATTERN.test(message)) {
    return false;
  }

  return RETRYABLE_ERROR_PATTERN.test(message);
}

/**
 * Calculate exponential backoff delay.
 * @param attempt - The attempt number (1-based)
 * @param baseDelayMs - Base delay in milliseconds (default: 2000)
 * @returns Delay in milliseconds
 */
export function calculateBackoffDelay(attempt: number, baseDelayMs = 2000): number {
  return baseDelayMs * Math.pow(2, attempt - 1);
}

/**
 * Wait for a delay, but can be interrupted via AbortSignal.
 */
export function interruptibleDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Retry interrupted'));
      return;
    }

    const timer = setTimeout(resolve, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Retry interrupted'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface RetryConfig {
  /** Maximum number of retry attempts (default: 3) */
  maxRetries: number;
  /** Base delay in milliseconds for exponential backoff (default: 2000) */
  baseDelayMs: number;
}

export const DEFAULT_RETRY_CONFIG: RetryConfig = {
  maxRetries: 3,
  baseDelayMs: 2000,
};
