import type { Agent, AgentMessage } from '@mariozechner/pi-agent-core';
import type { Api, AssistantMessage, Model, TextContent, UserMessage } from '@mariozechner/pi-ai';
import { completeSimple } from '@mariozechner/pi-ai';
import type { CompactionSummaryMessage } from './messages.js';

export interface CompactionConfig {
  /** Tokens to keep from recent messages (default: 20000) */
  keepRecentTokens: number;
  /** Reserve tokens for response (default: 16384) */
  reserveTokens: number;
  /** Context window size */
  contextWindow: number;
}

export interface CompactionState {
  /** Whether proactive compaction should run before next prompt */
  needsCompaction: boolean;
  /** Number of compactions performed */
  compactionCount: number;
}

const DEFAULT_CONFIG: CompactionConfig = {
  keepRecentTokens: 20000,
  reserveTokens: 16384,
  contextWindow: 200000,
};

/**
 * Estimate token count from messages (rough: ~4 chars per token).
 */
function estimateTokens(messages: AgentMessage[]): number {
  let chars = 0;
  for (const msg of messages) {
    if (!msg || typeof msg !== 'object') continue;
    chars += JSON.stringify(msg).length;
  }
  return Math.ceil(chars / 4);
}

/**
 * Find the split point in messages: keep recent messages within keepRecentTokens,
 * compact everything before that.
 */
function findSplitPoint(messages: AgentMessage[], keepRecentTokens: number): number {
  let tokenCount = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const msgTokens = Math.ceil(JSON.stringify(messages[i]).length / 4);
    tokenCount += msgTokens;
    if (tokenCount > keepRecentTokens) {
      return i + 1;
    }
  }
  return 0;
}

/**
 * Generate a summary of old messages using the LLM.
 */
async function generateSummary(
  messages: AgentMessage[],
  model: Model<any>,
  getApiKey?: () => string | undefined,
): Promise<string> {
  const messagesText = messages
    .map((msg) => {
      if (!msg || typeof msg !== 'object' || !('role' in msg)) return '';
      const role = (msg as { role: string }).role;
      const content = (msg as { content?: unknown }).content;
      const text =
        typeof content === 'string'
          ? content
          : Array.isArray(content)
            ? content
                .map((p: any) => p?.text || '')
                .filter(Boolean)
                .join('\n')
            : '';
      return `[${role}]: ${text}`;
    })
    .filter(Boolean)
    .join('\n\n');

  const summaryPrompt: UserMessage = {
    role: 'user',
    content: [
      {
        type: 'text',
        text: `Summarize the following conversation history concisely, preserving key decisions, file changes, and important context:\n\n${messagesText}`,
      } as TextContent,
    ],
    timestamp: Date.now(),
  };

  const assistantMessage: AssistantMessage = await completeSimple(
    model,
    {
      systemPrompt:
        'You are a conversation summarizer. Create a concise summary that preserves the key context, decisions, and state. Be brief but complete.',
      messages: [summaryPrompt],
      tools: [],
    },
    { apiKey: getApiKey?.() },
  );

  const textParts = Array.isArray(assistantMessage.content)
    ? assistantMessage.content
        .filter((p: any) => p.type === 'text')
        .map((p: any) => p.text)
        .join('\n')
    : '';

  if (!textParts) {
    throw new Error('Empty summary response');
  }

  return textParts;
}

/**
 * Perform context compaction on the agent's messages.
 * Splits messages into old (to compact) and recent (to keep),
 * generates a summary of old messages, and replaces them with a CompactionSummaryMessage.
 */
export async function performCompaction(
  agent: Agent,
  model: Model<any>,
  config: Partial<CompactionConfig> = {},
  getApiKey?: () => string | undefined,
): Promise<CompactionSummaryMessage | null> {
  const effectiveConfig = { ...DEFAULT_CONFIG, ...config };
  const messages = agent.state.messages as AgentMessage[];

  if (messages.length <= 2) {
    return null;
  }

  const splitPoint = findSplitPoint(messages, effectiveConfig.keepRecentTokens);

  if (splitPoint <= 0) {
    return null;
  }

  const oldMessages = messages.slice(0, splitPoint);
  const recentMessages = messages.slice(splitPoint);

  let summary: string;
  try {
    summary = await generateSummary(oldMessages, model, getApiKey);
  } catch {
    // Fallback: truncate without summary
    const summaryMessage: CompactionSummaryMessage = {
      role: 'compactionSummary',
      summary: '[Context was truncated due to length. Some earlier context may be lost.]',
      compactedMessageCount: oldMessages.length,
    };

    agent.replaceMessages([summaryMessage as unknown as AgentMessage, ...recentMessages]);
    return summaryMessage;
  }

  const summaryMessage: CompactionSummaryMessage = {
    role: 'compactionSummary',
    summary,
    compactedMessageCount: oldMessages.length,
  };

  agent.replaceMessages([summaryMessage as unknown as AgentMessage, ...recentMessages]);
  return summaryMessage;
}

/**
 * Check if proactive compaction is needed based on estimated token usage.
 */
export function shouldCompactProactively(
  messages: AgentMessage[],
  config: Partial<CompactionConfig> = {},
): boolean {
  const effectiveConfig = { ...DEFAULT_CONFIG, ...config };
  const tokenEstimate = estimateTokens(messages);
  return tokenEstimate > effectiveConfig.contextWindow - effectiveConfig.reserveTokens;
}

/**
 * Check if an error is a context overflow error.
 */
export function isContextOverflowError(error: unknown): boolean {
  if (!error) return false;
  const message = error instanceof Error ? error.message : String(error);
  return /context.?(window|length|limit|overflow)|too.?many.?tokens|maximum.?context/i.test(
    message,
  );
}
