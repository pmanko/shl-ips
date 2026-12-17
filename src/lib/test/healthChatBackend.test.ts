// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({
  LLM_API_KEY: undefined as string | undefined,
  LLM_API_BASE: 'http://gateway.test/v1' as string | undefined,
  LLM_MODEL: undefined as string | undefined,
  WAHS_ENGINE_URL: 'http://engine.test:8080' as string | undefined,
  WAHS_DEFAULT_MODEL: 'wahs-26b',
  WAHS_DEFAULT_PROFILE: 'core-enriched'
}));
vi.mock('$lib/server/config', () => config);

import { GET, POST } from '../../routes/(common)/api/health-chat/+server';

function chunk(delta: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return (
    'data: ' +
    JSON.stringify({
      id: 'chatcmpl-wahs-test',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'wahs-26b',
      choices: [{ index: 0, delta, finish_reason: null }],
      ...extra
    }) +
    '\n\n'
  );
}

const ENGINE_STREAM =
  chunk({ role: 'assistant', content: '' }, { x_wahs_stream: { event: 'context_ready' } }) +
  ': keepalive\n\n' +
  chunk({ content: 'You take metformin ' }) +
  chunk({ content: '[3].' }) +
  'data: ' +
  JSON.stringify({
    id: 'chatcmpl-wahs-test',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'wahs-26b',
    choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    x_wahs: { citations: [{ n: 3 }] }
  }) +
  '\n\ndata: [DONE]\n\n';

interface BackendCall {
  url: string;
  authorization: string | null;
  body: any;
}

function stubBackend() {
  const calls: BackendCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        authorization: new Headers(init?.headers).get('Authorization'),
        body: JSON.parse(String(init?.body))
      });
      return new Response(ENGINE_STREAM, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' }
      });
    })
  );
  return calls;
}

function ask(
  authorization?: string,
  extraBody: Record<string, unknown> = { record: '## Condition\n{"resourceType":"Condition"}' }
) {
  const request = new Request('http://localhost/api/health-chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(authorization ? { Authorization: authorization } : {})
    },
    body: JSON.stringify({
      mode: 'record',
      messages: [{ role: 'user', content: 'What medications am I taking?' }],
      ...extraBody
    })
  });
  return POST({ request, url: new URL(request.url) } as any);
}

function answerText(stream: string) {
  return stream
    .split('\n')
    .filter((line) => line.startsWith('0:'))
    .map((line) => JSON.parse(line.slice(2)))
    .join('');
}

describe('/api/health-chat backend selection', () => {
  beforeEach(() => {
    vi.stubEnv('HEALTH_CHAT_BACKEND', 'wahs-engine');
    config.LLM_API_KEY = undefined;
    config.LLM_API_BASE = 'http://gateway.test/v1';
    config.LLM_MODEL = undefined;
    config.WAHS_ENGINE_URL = 'http://engine.test:8080';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("sends the question to wahs-engine with the caller's own token", async () => {
    const calls = stubBackend();

    const response = await ask('Bearer patient-jwt');
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://engine.test:8080/v1/chat/completions');
    expect(calls[0].authorization).toBe('Bearer patient-jwt');
    expect(calls[0].body.model).toBe('wahs-26b');
    expect(calls[0].body.stream).toBe(true);
    expect(answerText(text)).toBe('You take metformin [3].');
  });

  it('accepts an engine address that already ends in /v1', async () => {
    config.WAHS_ENGINE_URL = 'http://engine.test:8080/v1/';
    const calls = stubBackend();

    await (await ask('Bearer patient-jwt')).text();

    expect(calls[0].url).toBe('http://engine.test:8080/v1/chat/completions');
  });

  it('responds 503 without calling the engine when there is no bearer token', async () => {
    const calls = stubBackend();

    const response = await ask();

    expect(response.status).toBe(503);
    expect(calls).toHaveLength(0);
  });

  it('calls the LLM gateway with user-selected or default selectable model when LLM_MODEL is unset', async () => {
    vi.unstubAllEnvs();
    config.LLM_API_KEY = 'gateway-key';
    const calls = stubBackend();

    const defaultRes = await ask('Bearer patient-jwt');
    await defaultRes.text();
    expect(defaultRes.status).toBe(200);
    expect(calls[0].url).toBe('http://gateway.test/v1/chat/completions');
    expect(calls[0].authorization).toBe('Bearer gateway-key');
    expect(calls[0].body.model).toBe('ollama/gemma4:12b');

    const chosenRes = await ask('Bearer patient-jwt', {
      record: '## Condition\n{"resourceType":"Condition"}',
      model: 'gemma4:26b'
    });
    await chosenRes.text();
    expect(chosenRes.status).toBe(200);
    expect(calls[1].body.model).toBe('ollama/gemma4:26b');
  });

  it('lets a request select gateway or wahs-engine explicitly and reports availability via GET', async () => {
    vi.stubEnv('HEALTH_CHAT_BACKEND', 'wahs-engine');
    config.LLM_API_KEY = 'gateway-key';
    const calls = stubBackend();

    const infoRes = await GET({} as any);
    expect(await infoRes.json()).toEqual({
      model: null,
      engineModel: 'wahs-26b',
      engineProfile: 'core-enriched',
      defaultBackend: 'wahs-engine',
      availableBackends: { gateway: true, 'wahs-engine': true }
    });

    const engineRes = await ask('Bearer patient-jwt', {
      backend: 'wahs-engine',
      engineModel: 'wahs-12b',
      profile: 'baseline',
      chartScope: {
        include_sources: ['UW Medicine'],
        exclude_resource_ids: ['MedicationRequest/w-1']
      }
    });
    await engineRes.text();
    expect(engineRes.status).toBe(200);
    expect(calls[0].url).toBe('http://engine.test:8080/v1/chat/completions');
    expect(calls[0].authorization).toBe('Bearer patient-jwt');
    expect(calls[0].body.model).toBe('wahs-12b');
    expect(calls[0].body.wahs).toEqual({
      profile: 'baseline',
      chart_scope: {
        include_sources: ['UW Medicine'],
        exclude_resource_ids: ['MedicationRequest/w-1']
      }
    });

    const gatewayRes = await ask('Bearer patient-jwt', {
      backend: 'gateway',
      model: 'gemma4:26b',
      record: '## Condition\n{"resourceType":"Condition"}'
    });
    await gatewayRes.text();
    expect(gatewayRes.status).toBe(200);
    expect(calls[1].url).toBe('http://gateway.test/v1/chat/completions');
    expect(calls[1].authorization).toBe('Bearer gateway-key');
    expect(calls[1].body.model).toBe('ollama/gemma4:26b');
  });
});
