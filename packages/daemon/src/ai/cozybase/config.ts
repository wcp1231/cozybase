import type { AgentProvider, AgentProviderRegistry, AgentRuntimeProvider } from '@cozybase/ai-runtime';
import {
  parsePiAgentModel,
  DEFAULT_PI_AGENT_MODEL,
  DEFAULT_PI_AGENT_MODEL_PROVIDER,
  getPiAgentModel,
} from '@cozybase/pi-agent';
import type { Workspace } from '../../core/workspace';
import {
  resolveEffectiveCozyBaseAgentConfig,
  type CozyBaseAgentProviderKind,
  getDefaultCozyBaseModel,
} from '../../modules/settings/cozybase-agent-config';

export interface CozyBaseRuntimeConfig {
  agentProvider: AgentRuntimeProvider & AgentProvider;
  providerKind: CozyBaseAgentProviderKind;
  model: unknown;
}

const PROVIDER_REGISTRY_KIND: Record<CozyBaseAgentProviderKind, string> = {
  'claude-code': 'claude',
  codex: 'codex',
  'pi-agent': 'pi-agent',
};

export function resolveCozyBaseRuntime(
  workspace: Workspace,
  providerRegistry: AgentProviderRegistry,
): CozyBaseRuntimeConfig {
  workspace.load();

  const config = resolveEffectiveCozyBaseAgentConfig({
    agentProvider: workspace.getPlatformRepo().settings.get('cozybase_agent.agent_provider'),
    model: workspace.getPlatformRepo().settings.get('cozybase_agent.model'),
    envAgentProvider: process.env.COZYBASE_AGENT_PROVIDER,
    envModel: process.env.COZYBASE_AGENT_MODEL,
  });

  const provider = providerRegistry.require(PROVIDER_REGISTRY_KIND[config.agentProvider]);
  if (!('createQuery' in provider) || typeof provider.createQuery !== 'function') {
    throw new Error(`CozyBase provider '${config.agentProvider}' does not support query-backed sessions`);
  }

  if (config.agentProvider === 'pi-agent') {
    const parsed = parsePiAgentModel(config.model);
    const resolvedProvider = parsed?.provider ?? DEFAULT_PI_AGENT_MODEL_PROVIDER;
    const modelName = parsed?.model ?? DEFAULT_PI_AGENT_MODEL;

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
      agentProvider: provider as AgentRuntimeProvider & AgentProvider,
      providerKind: config.agentProvider,
      model: resolvedModel,
    };
  }

  return {
    agentProvider: provider as AgentRuntimeProvider & AgentProvider,
    providerKind: config.agentProvider,
    model: config.model,
  };
}
