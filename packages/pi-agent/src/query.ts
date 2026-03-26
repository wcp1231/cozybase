import type {
  AgentEvent,
  AgentQuery,
  AgentQueryConfig,
  AgentSessionSpec,
} from '@cozybase/ai-runtime/types';
import { PiAgentRuntimeSession } from './session.js';

/**
 * PiAgentQuery adapts the subscription-based PiAgentRuntimeSession
 * into an AsyncIterable<AgentEvent> for the AgentProvider interface.
 */
export class PiAgentQuery implements AgentQuery {
  private session: PiAgentRuntimeSession | null = null;
  private closed = false;

  constructor(private readonly config: AgentQueryConfig) {}

  async *[Symbol.asyncIterator](): AsyncIterator<AgentEvent> {
    const events: AgentEvent[] = [];
    let resolve: (() => void) | null = null;
    let done = false;

    const spec: AgentSessionSpec = {
      systemPrompt: this.config.systemPrompt,
      model: this.config.model,
      cwd: this.config.cwd,
      toolMode: 'native',
      nativeTools: (this.config.providerOptions as any)?.nativeTools,
      providerOptions: this.config.providerOptions,
    };

    this.session = new PiAgentRuntimeSession(spec);

    // Restore from previous session if resuming
    if (this.config.resumeSessionId && (this.config.providerOptions as any)?.snapshot) {
      await this.session.restoreSnapshot((this.config.providerOptions as any).snapshot);
    }

    const unsubscribe = this.session.subscribe((event) => {
      events.push(event);
      if (event.type === 'conversation.run.completed' || event.type === 'conversation.error') {
        done = true;
      }
      resolve?.();
    });

    // Start the prompt
    const promptDone = this.session.prompt(this.config.prompt).catch((error) => {
      events.push({
        type: 'conversation.error',
        message: error instanceof Error ? error.message : String(error),
      });
      done = true;
      resolve?.();
    });

    try {
      while (!this.closed) {
        // Yield any buffered events
        while (events.length > 0) {
          yield events.shift()!;
        }

        if (done) break;

        // Wait for next event
        await new Promise<void>((r) => {
          resolve = r;
        });
        resolve = null;
      }

      // Yield remaining events
      while (events.length > 0) {
        yield events.shift()!;
      }
    } finally {
      unsubscribe();
      await promptDone;
      this.session.close();
      this.session = null;
    }
  }

  async interrupt(): Promise<void> {
    await this.session?.interrupt();
  }

  close(): void {
    this.closed = true;
    this.session?.close();
    this.session = null;
  }
}
