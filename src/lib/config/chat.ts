// Limits shared by the health record chat client (HealthChat.svelte, recordContext.ts) and its
// server endpoint (/api/health-chat), so both sides agree on what a valid request looks like.

/** Endpoint the chat component posts to */
export const HEALTH_CHAT_API = '/api/health-chat';

/**
 * How the chat gives the model the patient's record:
 * - 'record': the serialized record is sent with every question (see MAX_RECORD_CHARS)
 * - 'tools':  no record is sent; the model calls client-side tools (recordTools.ts) to search it
 */
export type HealthChatMode = 'record' | 'tools';
/** Mode the chat starts in; users can switch it in the chat */
export const DEFAULT_HEALTH_CHAT_MODE: HealthChatMode = 'record';

/** Which OpenAI-compatible backend answers /api/health-chat */
export type HealthChatBackend = 'gateway' | 'wahs-engine';

/** Models exposed by wahs-engine when Use WAHS Engine is enabled */
export const ENGINE_MODELS = ['wahs-26b', 'wahs-12b', 'wahs-e4b'] as const;
export type EngineModel = (typeof ENGINE_MODELS)[number];

/** Condensation and enrichment profiles exposed by wahs-engine */
export const ENGINE_PROFILES = [
  { id: 'core-enriched', label: 'core-enriched (Thorough 16k, Default)' },
  { id: 'fast-enriched', label: 'fast-enriched (Fast 4k + Enrichers)' },
  { id: 'balanced-enriched', label: 'balanced-enriched (Balanced 8k + Enrichers)' },
  { id: 'baseline', label: 'baseline (Verbatim only)' },
  { id: 'full-enriched', label: 'full-enriched (+Guidelines)' },
  { id: 'temporal', label: 'temporal' },
  { id: 'terminology', label: 'terminology' },
  { id: 'temporal-terminology', label: 'temporal-terminology' },
  { id: 'rag-overflow', label: 'rag-overflow' }
] as const;
export const ENGINE_PROFILE_IDS = [
  'core-enriched',
  'fast-enriched',
  'balanced-enriched',
  'baseline',
  'full-enriched',
  'temporal',
  'terminology',
  'temporal-terminology',
  'rag-overflow'
] as const;
export type EngineProfile = (typeof ENGINE_PROFILE_IDS)[number];

/**
 * Optional declarative chart scope forwarded to wahs-engine as `wahs.chart_scope` ("Model B"
 * select/curate scope before asking questions, without minting an intermediate IPS).
 */
export interface WahsChartScope {
  include_sources?: string[];
  exclude_sources?: string[];
  include_categories?: string[];
  exclude_categories?: string[];
  include_resource_types?: string[];
  exclude_resource_types?: string[];
  include_resource_ids?: string[];
  exclude_resource_ids?: string[];
  ips_bundle_id?: string;
  date_from?: string;
  date_to?: string;
}

/**
 * Models users can choose from when the server has no LLM_MODEL configured. The first is the
 * default. Names are as the gateway's Ollama backend knows them; the server adds
 * SELECTABLE_MODEL_PREFIX to route them through the gateway (LiteLLM's "ollama/*" entry).
 */
export const SELECTABLE_MODELS = [
  'gemma4:12b',
  'gemma4:26b',
  'gemma4:e2b',
  'gemma4:e4b',
  'granite3.3:8b',
  'hermes3:8b',
  'llama3.1:8b',
  'llama3.2:3b',
  'medgemma1.5:latest',
  'mistral-nemo:12b',
  'mistral:7b',
  'qwen2.5:14b',
  'qwen3:14b',
  'qwen3:4b',
  'qwen3:8b',
  'smollm2:latest'
] as const;
export type SelectableModel = (typeof SELECTABLE_MODELS)[number];
export const SELECTABLE_MODEL_PREFIX = 'ollama/';

/** Most model calls per question in 'tools' mode (each tool round trip is one more) */
export const MAX_TOOL_STEPS = 6;

/**
 * Upper bound on the serialized health record sent with each question. Kept below
 * adapter-node's default 512 KB BODY_SIZE_LIMIT with room left for the conversation itself.
 * Smarter context selection and compression happen downstream of this app.
 */
export const MAX_RECORD_CHARS = 300_000;

/** Longest single message (user question or prior assistant answer) the server accepts */
export const MAX_MESSAGE_CHARS = 8_000;

/** Most recent messages forwarded to the model; older turns are dropped on the server */
export const MAX_HISTORY_MESSAGES = 20;
