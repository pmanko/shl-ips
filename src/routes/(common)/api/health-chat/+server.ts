import { json, type RequestHandler } from '@sveltejs/kit';
import { createHealthChatHandler } from '$lib/server/healthChat';
import { healthChatConfig, healthChatModel } from '$lib/server/healthChatBackend';

// Access is checked in hooks.server.ts, which requires a valid bearer token for /api/*.
// Instances can disable this endpoint with INSTANCE_CONFIG.disallowedEndpoints: ['health-chat'].

// The model is chosen per request because wahs-engine needs the caller's own bearer token and
// gateway mode honors LLM_MODEL or the user's selected model (see healthChatBackend.ts).
export const POST: RequestHandler = (event) =>
  createHealthChatHandler({
    model: (selected, selection) => healthChatModel(event.request, selected, selection)
  })(event);

// Tells the chat whether the gateway model is fixed by configuration (shown as is) or null (in
// which case the chat offers SELECTABLE_MODELS), plus which chat backends are available
export const GET: RequestHandler = () => json(healthChatConfig());
