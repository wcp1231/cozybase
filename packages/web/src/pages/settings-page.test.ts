import { describe, expect, test } from 'bun:test';
import { buildProviderOptions } from './settings-page';

describe('buildProviderOptions', () => {
  test('disables providers with no available models', () => {
    const options = buildProviderOptions(
      ['codex', 'pi-agent'],
      {
        codex: ['gpt-5.4'],
        'pi-agent': [],
      },
    );

    expect(options).toEqual([
      {
        value: 'codex',
        disabled: false,
        helperText: '1 个模型可用',
      },
      {
        value: 'pi-agent',
        disabled: true,
        helperText: '不可用，缺少凭据',
      },
    ]);
  });
});
