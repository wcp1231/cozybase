import { describe, expect, mock, test } from 'bun:test';

mock.module('@cozybase/pi-agent', () => ({
  DEFAULT_PI_AGENT_MODEL: 'claude-sonnet-4-20250514',
  DEFAULT_PI_AGENT_MODEL_PROVIDER: 'anthropic',
  formatPiAgentModel: (provider: string, model: string) => `${provider}:${model}`,
  getPiAgentModelList: () => ({
    providers: [],
    modelsByProvider: {},
  }),
  isValidPiAgentModel: () => false,
}));

const { getBuilderProviderMeta } = await import('../../src/modules/settings/agent-config.ts');
const { getOperatorProviderMeta } = await import('../../src/modules/settings/operator-agent-config.ts');
const { getCozyBaseProviderMeta } = await import('../../src/modules/settings/cozybase-agent-config.ts');

describe('agent provider meta', () => {
  test('does not fabricate a pi-agent fallback model when no pi-agent credentials exist', () => {
    expect(getBuilderProviderMeta().models['pi-agent']).toEqual([]);
    expect(getOperatorProviderMeta().models['pi-agent']).toEqual([]);
    expect(getCozyBaseProviderMeta().models['pi-agent']).toEqual([]);
  });
});
