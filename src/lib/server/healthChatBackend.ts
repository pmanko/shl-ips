import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModelV1 } from 'ai';
import {
  SELECTABLE_MODEL_PREFIX,
  SELECTABLE_MODELS,
  type EngineModel,
  type EngineProfile,
  type HealthChatBackend,
  type SelectableModel,
  type WahsChartScope
} from '$lib/config/chat';
import {
  LLM_API_BASE,
  LLM_API_KEY,
  LLM_MODEL,
  WAHS_DEFAULT_MODEL,
  WAHS_DEFAULT_PROFILE,
  WAHS_ENGINE_URL
} from '$lib/server/config';

// Picks the model that answers the health record chat (/api/health-chat), by the
// HEALTH_CHAT_BACKEND environment variable or an explicit per-request backend choice.
//
// 'gateway' (default): calls the LLM gateway directly with LLM_API_KEY and LLM_API_BASE.
//
// 'wahs-engine': forwards the question to wahs-engine using the OpenAI-compatible protocol.
// The engine reads and condenses the patient's FHIR record itself using the caller's bearer token.

export interface HealthChatModelSelection {
  backend?: HealthChatBackend;
  engineModel?: EngineModel;
  profile?: EngineProfile;
  chartScope?: WahsChartScope;
}

// Read per request rather than exported from $lib/server/config, so tests that mock that module
// with only the gateway settings keep working
export function defaultHealthChatBackend(): HealthChatBackend {
  return process.env.HEALTH_CHAT_BACKEND === 'wahs-engine' && Boolean(WAHS_ENGINE_URL)
    ? 'wahs-engine'
    : 'gateway';
}

export function availableHealthChatBackends(): Record<HealthChatBackend, boolean> {
  return {
    gateway: Boolean(LLM_API_KEY && LLM_API_BASE),
    'wahs-engine': Boolean(WAHS_ENGINE_URL)
  };
}

export function healthChatConfig() {
  return {
    model: LLM_MODEL ?? null,
    engineModel: WAHS_ENGINE_URL ? WAHS_DEFAULT_MODEL : null,
    engineProfile: WAHS_ENGINE_URL ? WAHS_DEFAULT_PROFILE : null,
    defaultBackend: defaultHealthChatBackend(),
    availableBackends: availableHealthChatBackends()
  };
}

function engineV1Base(rawUrl: string): string {
  const trimmed = rawUrl.replace(/\/+$/, '');
  return trimmed.endsWith('/v1') ? trimmed : `${trimmed}/v1`;
}

/** The caller's bearer token, already validated for /api/* by hooks.server.ts */
function callerToken(request: Request): string | undefined {
  const auth = request.headers.get('Authorization');
  if (!auth || !auth.startsWith('Bearer ')) return undefined;
  const token = auth.slice('Bearer '.length).trim();
  return token || undefined;
}

/**
 * Returns the model for this request, or undefined when chat can't be served (no gateway key/URL,
 * or no patient token / engine URL for wahs-engine), in which case the handler responds 503.
 */
export function healthChatModel(
  request: Request,
  selectedModel?: SelectableModel,
  selection?: HealthChatModelSelection
): LanguageModelV1 | undefined {
  const backend = selection?.backend ?? defaultHealthChatBackend();
  if (backend === 'gateway') {
    // The generic OpenAI-compatible provider rather than @ai-sdk/openai: the latter treats any
    // model id starting with "o" (e.g. "ollama/mistral:7b") as an OpenAI reasoning model and
    // rewrites the request for it (system prompt sent as a "developer" message, sampling
    // settings dropped).
    if (!LLM_API_KEY || !LLM_API_BASE) return undefined;
    const modelId =
      LLM_MODEL ?? SELECTABLE_MODEL_PREFIX + (selectedModel ?? SELECTABLE_MODELS[0]);
    return createOpenAICompatible({
      name: 'llm-gateway',
      baseURL: LLM_API_BASE,
      apiKey: LLM_API_KEY
    }).chatModel(modelId);
  }

  if (!WAHS_ENGINE_URL) return undefined;
  const token = callerToken(request);
  if (!token) return undefined;
  const chosenEngineModel = selection?.engineModel ?? WAHS_DEFAULT_MODEL;
  const chosenProfile = selection?.profile ?? WAHS_DEFAULT_PROFILE;
  const wahsOptions: Record<string, unknown> = {};
  if (chosenProfile) wahsOptions.profile = chosenProfile;
  if (selection?.chartScope) wahsOptions.chart_scope = selection.chartScope;
  const hasWahsOptions = Object.keys(wahsOptions).length > 0;
  return createOpenAICompatible({
    name: 'wahs-engine',
    baseURL: engineV1Base(WAHS_ENGINE_URL),
    apiKey: token,
    fetch: (url, init) => {
      const body =
        typeof init?.body === 'string' && hasWahsOptions
          ? JSON.stringify({
              ...JSON.parse(init.body),
              wahs: wahsOptions
            })
          : init?.body;
      return fetch(url, { ...init, body });
    }
  }).chatModel(chosenEngineModel);
}
