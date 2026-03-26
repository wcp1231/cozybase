import type {
  AgentProvider,
  AgentQuery,
  AgentQueryConfig,
  AgentRuntimeProvider,
  AgentRuntimeSession,
  AgentSessionSpec,
} from '@cozybase/ai-runtime/types';
import { PiAgentQuery } from './query.js';
import { PiAgentRuntimeSession } from './session.js';

/**
 * PiAgentProvider implements both AgentRuntimeProvider (subscription-based)
 * and AgentProvider (async-iterable) interfaces.
 *
 * - createSession() returns a PiAgentRuntimeSession (native, subscription-based)
 * - createQuery() returns a PiAgentQuery (adapted to AsyncIterable<AgentEvent>)
 */
export class PiAgentProvider implements AgentRuntimeProvider, AgentProvider {
  readonly kind = 'pi-agent';

  readonly capabilities = {
    toolModes: ['native', 'none'],
    supportsResume: true,
    supportsWorkingDirectory: true,
    supportsContextTransform: true,
    supportsHistoryProjection: true,
  } as const;

  async createSession(spec: AgentSessionSpec): Promise<AgentRuntimeSession> {
    return new PiAgentRuntimeSession(spec);
  }

  createQuery(config: AgentQueryConfig): AgentQuery {
    return new PiAgentQuery(config);
  }

  async isAvailable(): Promise<boolean> {
    return true;
  }

  dispose(): void {}
}
