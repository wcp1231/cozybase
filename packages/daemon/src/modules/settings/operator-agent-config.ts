import {
  DEFAULT_PI_AGENT_MODEL,
  DEFAULT_PI_AGENT_MODEL_PROVIDER,
  formatPiAgentModel,
  getPiAgentModelList,
  getPiAgentEnvApiKey,
  isValidPiAgentModel as isValidPiModel,
} from '@cozybase/pi-agent';

export const VALID_OPERATOR_AGENT_PROVIDERS = ['claude-code', 'codex', 'pi-agent'] as const;

export type OperatorAgentProviderKind = (typeof VALID_OPERATOR_AGENT_PROVIDERS)[number];

export const VALID_OPERATOR_MODELS: Record<Exclude<OperatorAgentProviderKind, 'pi-agent'>, readonly string[]> = {
  codex: ['gpt-5.4', 'gpt-5.3-codex'],
  'claude-code': ['claude-sonnet-4-6', 'claude-opus-4-6'],
};

export const DEFAULT_OPERATOR_AGENT_PROVIDER: OperatorAgentProviderKind = 'codex';
export { DEFAULT_PI_AGENT_MODEL };

const DEFAULT_PI_AGENT_COMBINED = formatPiAgentModel(DEFAULT_PI_AGENT_MODEL_PROVIDER, DEFAULT_PI_AGENT_MODEL);

export interface StoredOperatorAgentConfig {
  agentProvider?: string | null;
  model?: string | null;
}

export interface EffectiveOperatorAgentConfig {
  agentProvider: OperatorAgentProviderKind;
  model: string;
}

export function normalizeOperatorAgentProvider(value: string | null | undefined): OperatorAgentProviderKind | null {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  if (normalized === 'claude') {
    return 'claude-code';
  }
  if (VALID_OPERATOR_AGENT_PROVIDERS.includes(normalized as OperatorAgentProviderKind)) {
    return normalized as OperatorAgentProviderKind;
  }
  return null;
}

export function getDefaultOperatorModel(provider: OperatorAgentProviderKind): string {
  if (provider === 'pi-agent') {
    return DEFAULT_PI_AGENT_COMBINED;
  }
  return VALID_OPERATOR_MODELS[provider][0] ?? '';
}

export function isValidOperatorModelForProvider(
  provider: Exclude<OperatorAgentProviderKind, 'pi-agent'>,
  model: string,
): boolean {
  return VALID_OPERATOR_MODELS[provider].includes(model as (typeof VALID_OPERATOR_MODELS)[typeof provider][number]);
}

export function isValidPiAgentModel(model: string): boolean {
  return isValidPiModel(model);
}

export function resolveEffectiveOperatorAgentConfig(
  params: StoredOperatorAgentConfig,
): EffectiveOperatorAgentConfig {
  const provider = normalizeOperatorAgentProvider(params.agentProvider) ?? DEFAULT_OPERATOR_AGENT_PROVIDER;

  if (provider === 'pi-agent') {
    const candidateModel = params.model?.trim() || DEFAULT_PI_AGENT_COMBINED;

    return {
      agentProvider: provider,
      model: isValidPiAgentModel(candidateModel)
        ? candidateModel
        : DEFAULT_PI_AGENT_COMBINED,
    };
  }

  const candidateModel = params.model?.trim() || getDefaultOperatorModel(provider);
  return {
    agentProvider: provider,
    model: isValidOperatorModelForProvider(provider, candidateModel)
      ? candidateModel
      : getDefaultOperatorModel(provider),
  };
}

export function getOperatorProviderMeta() {
  const piModels = getPiAgentModelList();
  const combined: string[] = [];
  for (const [p, models] of Object.entries(piModels.modelsByProvider)) {
    for (const m of models) {
      combined.push(formatPiAgentModel(p, m));
    }
  }
  return {
    providers: VALID_OPERATOR_AGENT_PROVIDERS,
    models: {
      ...VALID_OPERATOR_MODELS,
      'pi-agent': combined,
    } as Record<OperatorAgentProviderKind, readonly string[]>,
  };
}

export function resolvePiApiKey(provider: string): string | undefined {
  return getPiAgentEnvApiKey(provider);
}
