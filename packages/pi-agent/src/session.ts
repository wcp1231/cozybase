import { Agent, type AgentMessage } from '@mariozechner/pi-agent-core';
import type { Model } from '@mariozechner/pi-ai';
type AnyModel = Model<any>;
import type {
  AgentEvent,
  AgentRuntimeSession,
  AgentSessionSpec,
  ProviderSessionSnapshot,
  StoredMessage,
} from '@cozybase/ai-runtime/types';
import {
  calculateBackoffDelay,
  DEFAULT_RETRY_CONFIG,
  interruptibleDelay,
  isRetryableError,
  type RetryConfig,
} from './auto-retry.js';
import {
  isContextOverflowError,
  performCompaction,
  shouldCompactProactively,
  type CompactionConfig,
  type CompactionState,
} from './compaction.js';
import { convertToLlm } from './messages.js';

interface PiAgentSessionOptions {
  getApiKey?: (provider: string) => Promise<string | undefined> | string | undefined;
}

export class PiAgentRuntimeSession implements AgentRuntimeSession {
  private readonly listeners = new Set<(event: AgentEvent) => void>();
  private readonly agent: Agent;
  private readonly providerKind = 'pi-agent';
  private readonly model: AnyModel;
  private readonly getApiKey?: (provider: string) => Promise<string | undefined> | string | undefined;
  private messageCounter = 0;
  private toolCounter = 0;
  private activeAssistantMessageId: string | null = null;
  private activeToolUseId: string | null = null;
  private activeToolName = 'tool';
  private unsubscribe: (() => void) | null = null;
  private isPrompting = false;
  private abortController: AbortController | null = null;

  // Auto-compaction state
  private compactionState: CompactionState = {
    needsCompaction: false,
    compactionCount: 0,
  };
  private readonly compactionConfig: Partial<CompactionConfig>;

  // Auto-retry state
  private readonly retryConfig: RetryConfig;

  constructor(private readonly spec: AgentSessionSpec) {
    const providerOptions = (spec.providerOptions ?? {}) as PiAgentSessionOptions;
    this.getApiKey = providerOptions.getApiKey;
    this.model = spec.model as AnyModel;

    this.compactionConfig = {};
    this.retryConfig = { ...DEFAULT_RETRY_CONFIG };

    this.agent = new Agent({
      getApiKey: providerOptions.getApiKey,
      initialState: spec.systemPrompt
        ? { systemPrompt: spec.systemPrompt }
        : undefined,
      convertToLlm: (messages: AgentMessage[]) => convertToLlm(messages) as never,
    });

    if (spec.systemPrompt) {
      this.agent.setSystemPrompt(spec.systemPrompt);
    }
    if (spec.model) {
      this.agent.setModel(spec.model as never);
    }
    if (spec.toolMode !== 'none') {
      this.agent.setTools(adaptTools(spec.nativeTools ?? []) as never);
    }

    this.unsubscribe = this.agent.subscribe((event: unknown) => {
      const mapped = this.mapAgentEvent(event);
      if (mapped) {
        this.emit(mapped);
      }
    });
  }

  subscribe(listener: (event: AgentEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async prompt(text: string): Promise<void> {
    if (this.isPrompting) {
      throw new Error('A prompt is already in progress');
    }

    this.isPrompting = true;
    this.abortController = new AbortController();

    try {
      // Proactive compaction check
      if (this.compactionState.needsCompaction) {
        await this.runCompaction();
        this.compactionState.needsCompaction = false;
      }

      await this.promptWithRetry(text);
    } finally {
      this.isPrompting = false;
      this.abortController = null;
    }
  }

  private async promptWithRetry(text: string): Promise<void> {
    let attempt = 0;

    while (true) {
      try {
        await this.agent.prompt(text);

        // Check if proactive compaction is needed for next turn
        if (shouldCompactProactively(this.agent.state.messages, this.compactionConfig)) {
          this.compactionState.needsCompaction = true;
        }

        return;
      } catch (error) {
        // Handle context overflow - try compaction + retry once
        if (isContextOverflowError(error)) {
          const compacted = await this.runCompaction();
          if (compacted) {
            try {
              await this.agent.continue();
              return;
            } catch (retryError) {
              // Compaction didn't help enough
              this.emit({
                type: 'conversation.error',
                message: `Context overflow after compaction: ${retryError instanceof Error ? retryError.message : String(retryError)}`,
              });
              return;
            }
          }
          // Compaction failed or wasn't possible
          this.emit({
            type: 'conversation.error',
            message: `Context overflow: ${error instanceof Error ? error.message : String(error)}`,
          });
          return;
        }

        // Handle retryable errors
        if (isRetryableError(error) && attempt < this.retryConfig.maxRetries) {
          attempt++;
          const delay = calculateBackoffDelay(attempt, this.retryConfig.baseDelayMs);

          try {
            await interruptibleDelay(delay, this.abortController?.signal);
          } catch {
            // Interrupted during delay
            return;
          }

          // Retry the prompt
          try {
            await this.agent.continue();
            return;
          } catch (continueError) {
            // Will loop and retry if still retryable
            if (attempt >= this.retryConfig.maxRetries) {
              this.emit({
                type: 'conversation.error',
                message: `Failed after ${attempt} retries: ${continueError instanceof Error ? continueError.message : String(continueError)}`,
              });
              return;
            }
          }
        } else {
          // Non-retryable error
          throw error;
        }
      }
    }
  }

  private async runCompaction(): Promise<boolean> {
    try {
      // Resolve the API key before compaction (getApiKey may be async)
      let resolvedApiKey: string | undefined;
      if (this.getApiKey) {
        const keyResult = this.getApiKey(this.model.api);
        resolvedApiKey = typeof keyResult === 'string'
          ? keyResult
          : (await keyResult) ?? undefined;
      }
      const apiKeyFn = resolvedApiKey ? () => resolvedApiKey : undefined;
      const result = await performCompaction(
        this.agent,
        this.model,
        this.compactionConfig,
        apiKeyFn,
      );
      if (result) {
        this.compactionState.compactionCount++;
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  async interrupt(): Promise<void> {
    this.abortController?.abort();
    this.agent.abort();
  }

  close(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.listeners.clear();
  }

  async exportSnapshot(): Promise<ProviderSessionSnapshot | null> {
    return {
      providerKind: this.providerKind,
      version: 1,
      state: {
        messages: this.agent.state.messages,
        compactionState: this.compactionState,
      },
    };
  }

  async restoreSnapshot(snapshot: ProviderSessionSnapshot): Promise<void> {
    if (snapshot.providerKind !== this.providerKind) {
      throw new Error(
        `Snapshot provider mismatch: expected '${this.providerKind}', got '${snapshot.providerKind}'`,
      );
    }

    const state = (snapshot.state ?? {}) as {
      messages?: unknown;
      compactionState?: CompactionState;
    };
    if (Array.isArray(state.messages)) {
      this.agent.replaceMessages(state.messages as never);
    }
    if (state.compactionState) {
      this.compactionState = { ...state.compactionState };
    }
  }

  async getHistory(): Promise<StoredMessage[]> {
    return toStoredHistory(this.agent.state.messages);
  }

  private emit(event: AgentEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  private mapAgentEvent(event: unknown): AgentEvent | null {
    const raw = event as Record<string, any>;
    switch (raw.type) {
      case 'agent_start':
        return { type: 'conversation.run.started' };
      case 'agent_end':
        return { type: 'conversation.run.completed', sessionId: '' };
      case 'message_start': {
        if (raw.message?.role !== 'assistant') {
          return null;
        }

        // Check if this is a thinking message
        const content = raw.message?.content;
        const isThinking =
          Array.isArray(content) &&
          content.length > 0 &&
          content[0]?.type === 'thinking';

        const role = isThinking ? ('thinking' as const) : ('assistant' as const);
        this.activeAssistantMessageId = `msg-${++this.messageCounter}`;

        return {
          type: 'conversation.message.started',
          messageId: this.activeAssistantMessageId,
          role,
        };
      }
      case 'message_update': {
        const delta = extractAssistantDelta(raw.assistantMessageEvent);
        if (!this.activeAssistantMessageId || !delta) {
          return null;
        }

        // Determine role from the update event
        const updateType = raw.assistantMessageEvent?.type;
        const role =
          updateType === 'thinking_delta'
            ? ('thinking' as const)
            : ('assistant' as const);

        return {
          type: 'conversation.message.delta',
          messageId: this.activeAssistantMessageId,
          role,
          delta,
        };
      }
      case 'message_end': {
        if (!this.activeAssistantMessageId || raw.message?.role !== 'assistant') {
          return null;
        }
        const messageId = this.activeAssistantMessageId;
        this.activeAssistantMessageId = null;
        return {
          type: 'conversation.message.completed',
          messageId,
          role: 'assistant',
          content: extractMessageText(raw.message),
        };
      }
      case 'tool_execution_start':
        this.activeToolUseId = extractToolUseId(raw) ?? `tool-${++this.toolCounter}`;
        this.activeToolName = extractToolName(raw);
        return {
          type: 'conversation.tool.started',
          toolUseId: this.activeToolUseId,
          toolName: this.activeToolName,
          input: extractToolInput(raw),
        };
      case 'tool_execution_end': {
        const toolUseId =
          this.activeToolUseId ?? extractToolUseId(raw) ?? `tool-${++this.toolCounter}`;
        const toolName = this.activeToolName || extractToolName(raw);
        this.activeToolUseId = null;
        this.activeToolName = 'tool';
        return {
          type: 'conversation.tool.completed',
          toolUseId,
          toolName,
          summary: extractToolSummary(raw),
        };
      }
      default:
        return null;
    }
  }
}

// --- Tool adaptation ---

/**
 * Adapt external tools to pi-agent-core AgentTool format.
 * Handles tools that may use `schema` instead of `parameters`,
 * or have a simple `execute(input)` instead of `execute(toolCallId, params, signal, onUpdate)`.
 */
function adaptTools(tools: unknown[]): unknown[] {
  return tools.map((tool) => {
    const t = tool as Record<string, any>;

    // Already has `parameters` — assume it's already an AgentTool
    if (t.parameters) return t;

    // Convert from action format (schema + simple execute) to AgentTool format
    const adapted: Record<string, any> = {
      name: t.name,
      label: t.label ?? t.name,
      description: t.description,
      parameters: t.schema ?? t.inputSchema ?? {},
    };

    if (typeof t.execute === 'function') {
      const originalExecute = t.execute;
      // Detect if execute expects (toolCallId, params) or just (input)
      // Action-style tools have execute(input) with arity 1
      if (originalExecute.length <= 1) {
        adapted.execute = async (_toolCallId: string, params: unknown) => {
          const result = await originalExecute(params);
          if (result && typeof result === 'object' && Array.isArray((result as any).content)) {
            return result; // Already AgentToolResult format
          }
          const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
          return { content: [{ type: 'text', text }], details: undefined };
        };
      } else {
        adapted.execute = originalExecute;
      }
    }

    return adapted;
  });
}

// --- Helper functions ---

function extractAssistantDelta(event: Record<string, unknown> | undefined): string {
  if (!event) return '';

  const type = String(event.type ?? '');
  if (type && type !== 'text_delta' && type !== 'thinking_delta') return '';

  return String(event.delta ?? event.text ?? event.textDelta ?? '');
}

function extractMessageText(message: Record<string, any> | undefined): string {
  if (!message) return '';

  if (typeof message.content === 'string') return message.content;

  // pi-ai AssistantMessage.content is (TextContent | ThinkingContent | ToolCall)[]
  if (Array.isArray(message.content)) {
    return message.content
      .map((part: any) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          if (part.type === 'text') return String(part.text ?? '');
          if (part.type === 'thinking') return String(part.thinking ?? '');
          return '';
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }

  return String(message.text ?? '');
}

function extractToolUseId(event: Record<string, any>): string | null {
  return (
    String(
      event.toolCallId ??
        event.toolUseId ??
        '',
    ) || null
  );
}

function extractToolName(event: Record<string, any>): string {
  return String(
    event.toolName ??
      event.name ??
      'tool',
  );
}

function extractToolInput(event: Record<string, any>): Record<string, unknown> | undefined {
  const input = event.args ?? event.input;
  if (input && typeof input === 'object') {
    return input as Record<string, unknown>;
  }
  return undefined;
}

function extractToolSummary(event: Record<string, any>): string {
  // pi-agent-core 0.62.0: result is AgentToolResult { content: (TextContent|ImageContent)[], details: unknown }
  const result = event.result;
  if (result && typeof result === 'object') {
    if (Array.isArray(result.content)) {
      const text = result.content
        .map((part: any) => (part?.type === 'text' ? String(part.text ?? '') : ''))
        .filter(Boolean)
        .join('\n');
      if (text) return text;
    }
    if (typeof result === 'string') return result;
    return JSON.stringify(result);
  }
  if (typeof result === 'string' && result.trim()) return result;
  return 'completed';
}

function toStoredHistory(messages: AgentMessage[]): StoredMessage[] {
  const history: StoredMessage[] = [];

  for (const message of messages) {
    if (!message || typeof message !== 'object' || !('role' in message)) continue;

    if (message.role === 'user') {
      history.push({ role: 'user', content: extractUserContent(message.content) });
      continue;
    }
    if (message.role === 'assistant') {
      const content = extractAssistantContent(message.content);
      if (content) {
        history.push({ role: 'assistant', content });
      }
      continue;
    }
    if (message.role === 'toolResult') {
      history.push({
        role: 'tool',
        toolName: (message as any).toolName,
        status: 'done',
        summary: extractToolResultContent(message.content),
      });
    }
    // Skip custom messages (compactionSummary, bashExecution) in history
  }

  return history;
}

function extractUserContent(content: unknown): string {
  if (typeof content === 'string') return content;

  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (!part || typeof part !== 'object' || !('type' in part)) return '';
        return part.type === 'text' && 'text' in part ? String(part.text ?? '') : '';
      })
      .filter(Boolean)
      .join('\n');
  }

  return '';
}

function extractAssistantContent(content: unknown): string {
  if (!Array.isArray(content)) return '';

  return content
    .map((part) => {
      if (!part || typeof part !== 'object' || !('type' in part)) return '';
      if (part.type === 'text' && 'text' in part) return String(part.text ?? '');
      if (part.type === 'thinking' && 'thinking' in part)
        return String(part.thinking ?? '');
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

function extractToolResultContent(content: unknown): string {
  if (!Array.isArray(content)) return 'completed';

  const text = content
    .map((part) => {
      if (!part || typeof part !== 'object' || !('type' in part)) return '';
      return part.type === 'text' && 'text' in part ? String(part.text ?? '') : '';
    })
    .filter(Boolean)
    .join('\n');

  return text || 'completed';
}
