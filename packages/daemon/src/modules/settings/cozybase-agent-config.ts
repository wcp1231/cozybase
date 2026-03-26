import {
  DEFAULT_PI_AGENT_MODEL,
  DEFAULT_PI_AGENT_MODEL_PROVIDER,
  formatPiAgentModel,
  getPiAgentModelList,
  isValidPiAgentModel,
} from '@cozybase/pi-agent';

export const VALID_COZYBASE_AGENT_PROVIDERS = ['claude-code', 'codex', 'pi-agent'] as const;

export type CozyBaseAgentProviderKind = (typeof VALID_COZYBASE_AGENT_PROVIDERS)[number];

const STATIC_COZYBASE_MODELS: Record<Exclude<CozyBaseAgentProviderKind, 'pi-agent'>, readonly string[]> = {
  'claude-code': ['claude-sonnet-4-6', 'claude-opus-4-6'],
  codex: ['gpt-5.4', 'gpt-5.3-codex'],
};

export const DEFAULT_COZYBASE_AGENT_PROVIDER: CozyBaseAgentProviderKind = 'codex';
export const DEFAULT_COZYBASE_MODEL = 'gpt-5.4';

const DEFAULT_PI_AGENT_COMBINED = formatPiAgentModel(DEFAULT_PI_AGENT_MODEL_PROVIDER, DEFAULT_PI_AGENT_MODEL);

export interface StoredCozyBaseAgentConfig {
  agentProvider?: string | null;
  model?: string | null;
  envAgentProvider?: string | null;
  envModel?: string | null;
}

export interface EffectiveCozyBaseAgentConfig {
  agentProvider: CozyBaseAgentProviderKind;
  model: string;
}

export function normalizeCozyBaseAgentProvider(
  value: string | null | undefined,
): CozyBaseAgentProviderKind | null {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  if (normalized === 'claude') {
    return 'claude-code';
  }
  if (VALID_COZYBASE_AGENT_PROVIDERS.includes(normalized as CozyBaseAgentProviderKind)) {
    return normalized as CozyBaseAgentProviderKind;
  }
  return null;
}

export function getDefaultCozyBaseModel(provider: CozyBaseAgentProviderKind): string {
  if (provider === 'pi-agent') return DEFAULT_PI_AGENT_COMBINED;
  return STATIC_COZYBASE_MODELS[provider][0] ?? DEFAULT_COZYBASE_MODEL;
}

export function isValidCozyBaseModelForProvider(
  provider: CozyBaseAgentProviderKind,
  model: string,
): boolean {
  if (provider === 'pi-agent') {
    return isValidPiAgentModel(model);
  }
  return STATIC_COZYBASE_MODELS[provider].includes(
    model as (typeof STATIC_COZYBASE_MODELS)[typeof provider][number],
  );
}

export function resolveEffectiveCozyBaseAgentConfig(
  params: StoredCozyBaseAgentConfig,
): EffectiveCozyBaseAgentConfig {
  const provider =
    normalizeCozyBaseAgentProvider(params.agentProvider)
    ?? normalizeCozyBaseAgentProvider(params.envAgentProvider)
    ?? DEFAULT_COZYBASE_AGENT_PROVIDER;
  const candidateModel =
    firstNonEmpty(params.model, params.envModel) ?? getDefaultCozyBaseModel(provider);

  return {
    agentProvider: provider,
    model: isValidCozyBaseModelForProvider(provider, candidateModel)
      ? candidateModel
      : getDefaultCozyBaseModel(provider),
  };
}

export function getCozyBaseProviderMeta() {
  const piModels = getPiAgentModelList();
  const combined: string[] = [];
  for (const [p, models] of Object.entries(piModels.modelsByProvider)) {
    for (const m of models) {
      combined.push(formatPiAgentModel(p, m));
    }
  }
  return {
    providers: VALID_COZYBASE_AGENT_PROVIDERS,
    models: {
      ...STATIC_COZYBASE_MODELS,
      'pi-agent': combined,
    } as Record<CozyBaseAgentProviderKind, readonly string[]>,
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
