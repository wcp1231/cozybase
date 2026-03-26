import { getEnvApiKey, getModels, getProviders } from '@mariozechner/pi-ai';
import { getAuthenticatedProviders } from './auth.js';

export interface PiAgentModelInfo {
  id: string;
  name: string;
  provider: string;
}

/**
 * Get all providers that the user has access to (via env vars or OAuth credentials).
 */
export function getAvailableProviders(): string[] {
  const allProviders = getProviders();
  const authedProviders = new Set(getAuthenticatedProviders());

  return allProviders.filter(
    (p) => authedProviders.has(p) || getEnvApiKey(p) !== undefined,
  );
}

/**
 * Get models available for a specific provider.
 */
export function getModelsForProvider(provider: string): PiAgentModelInfo[] {
  try {
    const models = getModels(provider as never);
    return models.map((m) => ({
      id: m.id,
      name: m.name,
      provider: String(m.provider),
    }));
  } catch {
    return [];
  }
}

/**
 * Get all models the user can access across all available providers.
 * Returns a flat list grouped by provider.
 */
export function getAllAvailableModels(): PiAgentModelInfo[] {
  const providers = getAvailableProviders();
  return providers.flatMap((p) => getModelsForProvider(p));
}

/**
 * Get available model list for the pi-agent settings UI.
 * Only includes models from providers the user has credentials for
 * (env vars or ~/.pi/agent/auth.json OAuth credentials).
 */
export function getPiAgentModelList(): {
  providers: string[];
  modelsByProvider: Record<string, string[]>;
} {
  const providers = getAvailableProviders();
  const modelsByProvider: Record<string, string[]> = {};
  for (const p of providers) {
    const models = getModelsForProvider(p);
    if (models.length > 0) {
      modelsByProvider[p] = models.map((m) => m.id);
    }
  }
  return { providers, modelsByProvider };
}

/**
 * Check if a combined "provider:model" string is valid for pi-agent.
 * Validates that the model exists under the specified provider.
 * Also accepts bare model IDs for backwards compatibility (checks all providers).
 */
export function isValidPiAgentModel(combinedOrModel: string): boolean {
  const parsed = parsePiAgentModel(combinedOrModel);
  const { modelsByProvider } = getPiAgentModelList();

  if (parsed) {
    // Combined format: validate model under specific provider
    const providerModels = modelsByProvider[parsed.provider];
    return providerModels ? providerModels.includes(parsed.model) : false;
  }

  // Bare model ID: check all providers (legacy compat)
  return Object.values(modelsByProvider).some((ids) => ids.includes(combinedOrModel));
}

/**
 * Get a flat list of all available pi-agent model IDs.
 */
export function getPiAgentModelIds(): string[] {
  const { modelsByProvider } = getPiAgentModelList();
  return Object.values(modelsByProvider).flat();
}

export const DEFAULT_PI_AGENT_MODEL = 'claude-sonnet-4-20250514';
export const DEFAULT_PI_AGENT_MODEL_PROVIDER = 'anthropic';

/**
 * Parse a "provider:model" combined string.
 * Returns { provider, model } or null if invalid.
 */
export function parsePiAgentModel(combined: string): { provider: string; model: string } | null {
  const idx = combined.indexOf(':');
  if (idx <= 0 || idx === combined.length - 1) return null;
  return { provider: combined.slice(0, idx), model: combined.slice(idx + 1) };
}

/**
 * Format provider and model into a combined "provider:model" string.
 */
export function formatPiAgentModel(provider: string, model: string): string {
  return `${provider}:${model}`;
}
