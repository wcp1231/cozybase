import type { AgentProviderRegistry, AgentRuntimeProvider } from '@cozybase/ai-runtime';
import {
  createPiAgentApiKeyResolver,
  parsePiAgentModel,
  DEFAULT_PI_AGENT_MODEL,
  DEFAULT_PI_AGENT_MODEL_PROVIDER,
  getPiAgentModel,
} from '@cozybase/pi-agent';
import type { Workspace } from '../../core/workspace';
import { resolveEffectiveAgentConfig } from '../../modules/settings/agent-config';
import {
  DEFAULT_OPERATOR_AGENT_PROVIDER,
  type OperatorAgentProviderKind,
  getDefaultOperatorModel,
  normalizeOperatorAgentProvider,
  resolveEffectiveOperatorAgentConfig,
} from '../../modules/settings/operator-agent-config';

export interface OperatorRuntimeConfig {
  agentProvider: AgentRuntimeProvider;
  providerKind: OperatorAgentProviderKind;
  model: unknown;
  toolMode: 'native' | 'mcp';
  getApiKey?: (provider: string) => Promise<string | undefined> | string | undefined;
}

const PROVIDER_REGISTRY_KIND: Record<OperatorAgentProviderKind, string> = {
  'pi-agent': 'pi-agent',
  codex: 'codex',
  'claude-code': 'claude',
};

const PROVIDER_TOOL_MODE: Record<OperatorAgentProviderKind, 'native' | 'mcp'> = {
  'pi-agent': 'native',
  codex: 'mcp',
  'claude-code': 'mcp',
};

export function resolveOperatorRuntime(
  workspace: Workspace,
  providerRegistry: AgentProviderRegistry,
): OperatorRuntimeConfig {
  workspace.load();

  const platformRepo = workspace.getPlatformRepo();
  const storedAgentProvider = platformRepo.settings.get('operator.agent_provider');
  const storedModel = platformRepo.settings.get('operator.model');
  let configuredAgentProvider = normalizeOperatorAgentProvider(storedAgentProvider);
  const toolsDisabled =
    process.env.COZYBASE_OPERATOR_DISABLE_TOOLS === '1' ||
    process.env.COZYBASE_OPERATOR_DISABLE_TOOLS === 'true';

  if (!configuredAgentProvider && toolsDisabled) {
    configuredAgentProvider = resolveDebugOperatorProviderFromBuilder(workspace);
  }

  const providerKind = resolveAvailableProviderKind(
    providerRegistry,
    configuredAgentProvider,
    Boolean(configuredAgentProvider),
  );
  const hasStoredOperatorConfig = Boolean(storedAgentProvider || storedModel);
  let effectiveConfig = resolveEffectiveOperatorAgentConfig({
    agentProvider: storedAgentProvider,
    model: storedModel,
  });

  if (
    !hasStoredOperatorConfig &&
    toolsDisabled &&
    configuredAgentProvider &&
    configuredAgentProvider !== 'pi-agent'
  ) {
    const builder = resolveEffectiveAgentConfig({
      storedProvider: workspace.getPlatformRepo().settings.get('agent.provider'),
      storedModel: workspace.getPlatformRepo().settings.get('agent.model'),
      envProvider: process.env.COZYBASE_AGENT_PROVIDER,
      envModel: process.env.COZYBASE_AGENT_MODEL,
    });
    effectiveConfig = {
      agentProvider: configuredAgentProvider,
      model: builder.model,
    };
  }
  const registryProvider = providerRegistry.require(PROVIDER_REGISTRY_KIND[providerKind]);

  if (providerKind === 'pi-agent') {
    const parsed = parsePiAgentModel(effectiveConfig.model);
    const resolvedProvider = parsed?.provider ?? DEFAULT_PI_AGENT_MODEL_PROVIDER;
    const modelName = parsed?.model ?? DEFAULT_PI_AGENT_MODEL;

    const apiKeyResolver = createPiAgentApiKeyResolver();
    let resolvedModel: unknown;
    try {
      resolvedModel = getPiAgentModel(resolvedProvider as never, modelName as never);
    } catch {
      // getModel threw — fall through to default
    }
    if (!resolvedModel) {
      resolvedModel = getPiAgentModel(DEFAULT_PI_AGENT_MODEL_PROVIDER as never, DEFAULT_PI_AGENT_MODEL as never);
    }
    return {
      agentProvider: registryProvider,
      providerKind,
      model: resolvedModel,
      toolMode: PROVIDER_TOOL_MODE[providerKind],
      getApiKey: apiKeyResolver,
    };
  }

  return {
    agentProvider: registryProvider,
    providerKind,
    model: effectiveConfig.model || getDefaultOperatorModel(providerKind),
    toolMode: PROVIDER_TOOL_MODE[providerKind],
  };
}

function resolveAvailableProviderKind(
  providerRegistry: AgentProviderRegistry,
  providerKind: OperatorAgentProviderKind | null,
  explicit: boolean,
): OperatorAgentProviderKind {
  const resolved = providerKind ?? DEFAULT_OPERATOR_AGENT_PROVIDER;
  const registryKind = PROVIDER_REGISTRY_KIND[resolved];
  try {
    providerRegistry.require(registryKind);
    return resolved;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (resolved === DEFAULT_OPERATOR_AGENT_PROVIDER || explicit) {
      throw err;
    }
    console.warn(
      `[operator] Runtime provider '${resolved}' is unavailable. ` +
        `Falling back to '${DEFAULT_OPERATOR_AGENT_PROVIDER}'. ${message}`,
    );
    return DEFAULT_OPERATOR_AGENT_PROVIDER;
  }
}

function resolveDebugOperatorProviderFromBuilder(workspace: Workspace): OperatorAgentProviderKind {
  const builder = resolveEffectiveAgentConfig({
    storedProvider: workspace.getPlatformRepo().settings.get('agent.provider'),
    storedModel: workspace.getPlatformRepo().settings.get('agent.model'),
    envProvider: process.env.COZYBASE_AGENT_PROVIDER,
    envModel: process.env.COZYBASE_AGENT_MODEL,
  });
  if (builder.provider === 'codex') return 'codex';
  if (builder.provider === 'pi-agent') return 'pi-agent';
  return 'claude-code';
}
