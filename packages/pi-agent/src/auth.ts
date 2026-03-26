import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { getOAuthApiKey, type OAuthCredentials } from '@mariozechner/pi-ai/oauth';
import { getEnvApiKey } from '@mariozechner/pi-ai';

const AUTH_DIR = join(homedir(), '.pi', 'agent');
const AUTH_FILE = join(AUTH_DIR, 'auth.json');

type AuthStore = Record<string, OAuthCredentials>;

function loadAuth(): AuthStore {
  if (!existsSync(AUTH_FILE)) return {};
  try {
    return JSON.parse(readFileSync(AUTH_FILE, 'utf-8'));
  } catch {
    return {};
  }
}

function saveAuth(auth: AuthStore): void {
  try {
    writeFileSync(AUTH_FILE, JSON.stringify(auth, null, 2), 'utf-8');
  } catch {
    // Ignore write errors (read-only fs, etc.)
  }
}

/**
 * Create a getApiKey callback that resolves API keys from:
 * 1. ~/.pi/agent/auth.json (OAuth credentials, auto-refresh)
 * 2. Environment variables (ANTHROPIC_API_KEY, OPENAI_API_KEY, etc.)
 */
export function createPiAgentApiKeyResolver(): (provider: string) => Promise<string | undefined> {
  let authCache: AuthStore | null = null;

  return async (provider: string): Promise<string | undefined> => {
    // Try environment variables first
    const envKey = getEnvApiKey(provider);
    if (envKey) return envKey;

    // Try OAuth credentials from auth.json
    if (!authCache) {
      authCache = loadAuth();
    }

    if (!authCache[provider]) return undefined;

    try {
      const result = await getOAuthApiKey(provider, authCache);
      if (!result) return undefined;

      // Persist refreshed credentials
      authCache[provider] = result.newCredentials;
      saveAuth(authCache);

      return result.apiKey;
    } catch {
      return undefined;
    }
  };
}

/**
 * Get the list of provider IDs that have stored OAuth credentials.
 */
export function getAuthenticatedProviders(): string[] {
  const auth = loadAuth();
  return Object.keys(auth);
}
