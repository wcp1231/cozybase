import type { AgentTool } from '@mariozechner/pi-agent-core';
import { type Static, Type } from '@sinclair/typebox';
import { constants } from 'fs';
import { access as fsAccess, readFile as fsReadFile, writeFile as fsWriteFile } from 'fs/promises';
import {
  detectLineEnding,
  fuzzyFindText,
  generateDiffString,
  normalizeForFuzzyMatch,
  normalizeToLF,
  restoreLineEndings,
  stripBom,
} from './edit-diff.js';
import { resolveToCwd } from './path-utils.js';

const editSchema = Type.Object({
  path: Type.String({ description: 'Path to the file to edit (relative or absolute)' }),
  oldText: Type.String({ description: 'Exact text to find and replace (must match exactly)' }),
  newText: Type.String({ description: 'New text to replace the old text with' }),
});

export type EditToolInput = Static<typeof editSchema>;

export interface EditToolDetails {
  diff: string;
  firstChangedLine?: number;
}

export interface EditOperations {
  readFile: (absolutePath: string) => Promise<Buffer>;
  writeFile: (absolutePath: string, content: string) => Promise<void>;
  access: (absolutePath: string) => Promise<void>;
}

const defaultEditOperations: EditOperations = {
  readFile: (path) => fsReadFile(path),
  writeFile: (path, content) => fsWriteFile(path, content, 'utf-8'),
  access: (path) => fsAccess(path, constants.R_OK | constants.W_OK),
};

export interface EditToolOptions {
  operations?: EditOperations;
}

export function createEditTool(
  cwd: string,
  options?: EditToolOptions,
): AgentTool<typeof editSchema> {
  const ops = options?.operations ?? defaultEditOperations;

  return {
    name: 'edit',
    label: 'edit',
    description:
      'Edit a file by replacing exact text. The oldText must match exactly (including whitespace). Use this for precise, surgical edits.',
    parameters: editSchema,
    execute: async (
      _toolCallId: string,
      { path, oldText, newText }: { path: string; oldText: string; newText: string },
      signal?: AbortSignal,
    ) => {
      const absolutePath = resolveToCwd(path, cwd);

      if (signal?.aborted) {
        throw new Error('Operation aborted');
      }

      try {
        await ops.access(absolutePath);
      } catch {
        throw new Error(`File not found: ${path}`);
      }

      const buffer = await ops.readFile(absolutePath);
      const rawContent = buffer.toString('utf-8');

      const { bom, text: content } = stripBom(rawContent);

      const originalEnding = detectLineEnding(content);
      const normalizedContent = normalizeToLF(content);
      const normalizedOldText = normalizeToLF(oldText);
      const normalizedNewText = normalizeToLF(newText);

      const matchResult = fuzzyFindText(normalizedContent, normalizedOldText);

      if (!matchResult.found) {
        throw new Error(
          `Could not find the exact text in ${path}. The old text must match exactly including all whitespace and newlines.`,
        );
      }

      const fuzzyContent = normalizeForFuzzyMatch(normalizedContent);
      const fuzzyOldText = normalizeForFuzzyMatch(normalizedOldText);
      const occurrences = fuzzyContent.split(fuzzyOldText).length - 1;

      if (occurrences > 1) {
        throw new Error(
          `Found ${occurrences} occurrences of the text in ${path}. The text must be unique. Please provide more context to make it unique.`,
        );
      }

      const baseContent = matchResult.contentForReplacement;
      const newContent =
        baseContent.substring(0, matchResult.index) +
        normalizedNewText +
        baseContent.substring(matchResult.index + matchResult.matchLength);

      if (baseContent === newContent) {
        throw new Error(
          `No changes made to ${path}. The replacement produced identical content.`,
        );
      }

      const finalContent = bom + restoreLineEndings(newContent, originalEnding);
      await ops.writeFile(absolutePath, finalContent);

      const diffResult = generateDiffString(baseContent, newContent);
      return {
        content: [
          {
            type: 'text' as const,
            text: `Successfully replaced text in ${path}.`,
          },
        ],
        details: { diff: diffResult.diff, firstChangedLine: diffResult.firstChangedLine },
      };
    },
  };
}
