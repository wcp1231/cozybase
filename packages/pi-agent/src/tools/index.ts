export {
  type BashOperations,
  type BashToolDetails,
  type BashToolInput,
  type BashToolOptions,
  createBashTool,
} from './bash.js';
export {
  createEditTool,
  type EditOperations,
  type EditToolDetails,
  type EditToolInput,
  type EditToolOptions,
} from './edit.js';
export {
  createFindTool,
  type FindOperations,
  type FindToolDetails,
  type FindToolInput,
  type FindToolOptions,
} from './find.js';
export {
  createGrepTool,
  type GrepOperations,
  type GrepToolDetails,
  type GrepToolInput,
  type GrepToolOptions,
} from './grep.js';
export {
  createLsTool,
  type LsOperations,
  type LsToolDetails,
  type LsToolInput,
  type LsToolOptions,
} from './ls.js';
export {
  createReadTool,
  type ReadOperations,
  type ReadToolDetails,
  type ReadToolInput,
  type ReadToolOptions,
} from './read.js';
export {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_LINES,
  formatSize,
  type TruncationOptions,
  type TruncationResult,
  truncateHead,
  truncateLine,
  truncateTail,
} from './truncate.js';
export {
  createWriteTool,
  type WriteOperations,
  type WriteToolInput,
  type WriteToolOptions,
} from './write.js';

import type { AgentTool } from '@mariozechner/pi-agent-core';
import { type BashToolOptions, createBashTool } from './bash.js';
import { createEditTool } from './edit.js';
import { createFindTool } from './find.js';
import { createGrepTool } from './grep.js';
import { createLsTool } from './ls.js';
import { createReadTool, type ReadToolOptions } from './read.js';
import { createWriteTool } from './write.js';

export type Tool = AgentTool<any>;

export interface ToolsOptions {
  read?: ReadToolOptions;
  bash?: BashToolOptions;
}

/**
 * Create coding tools configured for a specific working directory.
 * Returns [read, bash, edit, write].
 */
export function createCodingTools(cwd: string, options?: ToolsOptions): Tool[] {
  return [
    createReadTool(cwd, options?.read),
    createBashTool(cwd, options?.bash),
    createEditTool(cwd),
    createWriteTool(cwd),
  ];
}

/**
 * Create read-only tools configured for a specific working directory.
 * Returns [read, grep, find, ls].
 */
export function createReadOnlyTools(cwd: string, options?: ToolsOptions): Tool[] {
  return [
    createReadTool(cwd, options?.read),
    createGrepTool(cwd),
    createFindTool(cwd),
    createLsTool(cwd),
  ];
}
