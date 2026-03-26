// Provider
export { PiAgentProvider } from './provider.js';
export { PiAgentRuntimeSession } from './session.js';
export { PiAgentQuery } from './query.js';

// Tools
export {
  createCodingTools,
  createReadOnlyTools,
  createReadTool,
  createBashTool,
  createEditTool,
  createWriteTool,
  createGrepTool,
  createFindTool,
  createLsTool,
  type Tool,
  type ToolsOptions,
  type ReadOperations,
  type ReadToolOptions,
  type BashOperations,
  type BashToolOptions,
  type EditOperations,
  type EditToolOptions,
  type WriteOperations,
  type WriteToolOptions,
  type GrepOperations,
  type GrepToolOptions,
  type FindOperations,
  type FindToolOptions,
  type LsOperations,
  type LsToolOptions,
} from './tools/index.js';

// Messages
export { convertToLlm, type BashExecutionMessage, type CompactionSummaryMessage } from './messages.js';

// Compaction
export { performCompaction, shouldCompactProactively, isContextOverflowError } from './compaction.js';

// Auto-retry
export { isRetryableError, calculateBackoffDelay, interruptibleDelay } from './auto-retry.js';

// Auth
export { createPiAgentApiKeyResolver, getAuthenticatedProviders } from './auth.js';

// Models
export {
  DEFAULT_PI_AGENT_MODEL,
  DEFAULT_PI_AGENT_MODEL_PROVIDER,
  formatPiAgentModel,
  getAvailableProviders,
  getModelsForProvider,
  getAllAvailableModels,
  getPiAgentModelIds,
  getPiAgentModelList,
  isValidPiAgentModel,
  parsePiAgentModel,
  type PiAgentModelInfo,
} from './models.js';

// Re-export from pi-ai so consumers use the same version (0.62.0)
// and avoid version skew with daemon's own pi-ai dependency.
export { getModel as getPiAgentModel, getEnvApiKey as getPiAgentEnvApiKey } from '@mariozechner/pi-ai';
