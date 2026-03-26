import type { AgentMessage } from '@mariozechner/pi-agent-core';
import type { TextContent, UserMessage } from '@mariozechner/pi-ai';

/**
 * Custom message roles for the pi-agent provider.
 * These are stored in the Agent's message history and converted
 * to standard LLM messages before being sent to the model.
 */

export interface BashExecutionMessage {
  role: 'bashExecution';
  command: string;
  output: string;
  exitCode: number | null;
}

export interface CompactionSummaryMessage {
  role: 'compactionSummary';
  summary: string;
  compactedMessageCount: number;
}

export type CustomMessage = BashExecutionMessage | CompactionSummaryMessage;

/**
 * Check if a message is a custom pi-agent message type.
 */
export function isCustomMessage(message: AgentMessage): boolean {
  if (!message || typeof message !== 'object' || !('role' in message)) return false;
  const role = (message as { role: string }).role;
  return role === 'bashExecution' || role === 'compactionSummary';
}

/**
 * Convert custom messages to standard LLM-compatible format.
 * Custom messages are converted to user role messages.
 * Standard messages (user, assistant, toolResult) pass through unchanged.
 */
export function convertToLlm(messages: AgentMessage[]): AgentMessage[] {
  return messages.map((message) => {
    if (!message || typeof message !== 'object' || !('role' in message)) {
      return message;
    }

    const role = (message as { role: string }).role;

    if (role === 'bashExecution') {
      const msg = message as unknown as BashExecutionMessage;
      const parts: string[] = [
        `[Bash Execution]`,
        `Command: ${msg.command}`,
        `Output:\n${msg.output}`,
      ];
      if (msg.exitCode !== null && msg.exitCode !== 0) {
        parts.push(`Exit code: ${msg.exitCode}`);
      }
      return {
        role: 'user',
        content: [{ type: 'text', text: parts.join('\n') } as TextContent],
      } as UserMessage;
    }

    if (role === 'compactionSummary') {
      const msg = message as unknown as CompactionSummaryMessage;
      return {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `[Context Summary - ${msg.compactedMessageCount} messages compacted]\n\n${msg.summary}\n\n[End of Context Summary]`,
          } as TextContent,
        ],
      } as UserMessage;
    }

    return message;
  });
}
