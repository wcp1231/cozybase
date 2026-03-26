import {
  DEFAULT_PI_AGENT_MODEL,
  DEFAULT_PI_AGENT_MODEL_PROVIDER,
  formatPiAgentModel,
  getPiAgentModelList,
  isValidPiAgentModel,
} from '@cozybase/pi-agent';

export const VALID_AGENT_PROVIDERS = ['claude', 'codex', 'pi-agent'] as const;

export type AgentProviderKind = (typeof VALID_AGENT_PROVIDERS)[number];

const STATIC_MODELS: Record<Exclude<AgentProviderKind, 'pi-agent'>, readonly string[]> = {
  claude: ['claude-sonnet-4-6', 'claude-opus-4-6'],
  codex: ['gpt-5.3-codex', 'gpt-5.4'],
};

const DEFAULT_PI_AGENT_COMBINED = formatPiAgentModel(DEFAULT_PI_AGENT_MODEL_PROVIDER, DEFAULT_PI_AGENT_MODEL);

export interface StoredAgentConfig {
  storedProvider?: string | null;
  storedModel?: string | null;
  envProvider?: string | null;
  envModel?: string | null;
}

export interface EffectiveAgentConfig {
  provider: AgentProviderKind;
  model: string;
}

/**
 * Get models for the settings UI.
 * For pi-agent, model IDs are in "provider:model" combined format.
 */
export function getValidModels(): Record<AgentProviderKind, readonly string[]> {
  const piModels = getPiAgentModelList();
  const combined: string[] = [];
  for (const [provider, models] of Object.entries(piModels.modelsByProvider)) {
    for (const model of models) {
      combined.push(formatPiAgentModel(provider, model));
    }
  }
  return {
    ...STATIC_MODELS,
    'pi-agent': combined,
  };
}

export function isValidAgentProvider(value: string): value is AgentProviderKind {
  return VALID_AGENT_PROVIDERS.includes(value as AgentProviderKind);
}

export function resolveAgentProviderKind(value: string | null | undefined): AgentProviderKind {
  const normalized = value?.trim().toLowerCase();
  if (normalized && isValidAgentProvider(normalized)) {
    return normalized;
  }
  return 'claude';
}

export function getDefaultAgentModel(provider: AgentProviderKind): string {
  if (provider === 'pi-agent') return DEFAULT_PI_AGENT_COMBINED;
  return STATIC_MODELS[provider][0] ?? '';
}

export function isValidModelForProvider(provider: AgentProviderKind, model: string): boolean {
  if (provider === 'pi-agent') {
    return isValidPiAgentModel(model);
  }
  return STATIC_MODELS[provider].includes(model as (typeof STATIC_MODELS)[typeof provider][number]);
}

export function resolveEffectiveAgentConfig(params: StoredAgentConfig): EffectiveAgentConfig {
  const provider = params.storedProvider
    ? resolveAgentProviderKind(params.storedProvider)
    : resolveAgentProviderKind(params.envProvider);
  const candidateModel = firstNonEmpty(params.storedModel, params.envModel);

  return {
    provider,
    model:
      candidateModel && isValidModelForProvider(provider, candidateModel)
        ? candidateModel
        : getDefaultAgentModel(provider),
  };
}

export function getBuilderProviderMeta() {
  return {
    providers: VALID_AGENT_PROVIDERS,
    models: getValidModels(),
  };
}

function firstNonEmpty(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) {
      return trimmed;
    }
  }
  return null;
}
