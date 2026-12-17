import { afterEach, describe, expect, it, vi } from 'vitest';
import { writable, type Writable } from 'svelte/store';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { fakeAuth } from '$lib/test/mocks';
import FHIRDataService from '$lib/utils/FHIRDataService';
import { ResourceCollection } from '$lib/utils/ResourceCollection';
import type { WahsChartScope } from '$lib/config/chat';

const { CATEGORY_SYSTEM, METHOD_SYSTEM, SOURCE_NAME_SYSTEM, PLACEHOLDER_SYSTEM } = vi.hoisted(() => ({
  CATEGORY_SYSTEM: 'http://test.example.com/category',
  METHOD_SYSTEM: 'http://test.example.com/method',
  SOURCE_NAME_SYSTEM: 'http://test.example.com/source-name',
  PLACEHOLDER_SYSTEM: 'http://test.example.com/placeholder'
}));

vi.mock('$lib/config/config', () => ({
  CATEGORY_SYSTEM,
  METHOD_SYSTEM,
  SOURCE_NAME_SYSTEM,
  PLACEHOLDER_SYSTEM,
  IDENTIFIER_SYSTEM: 'http://keycloak.example.com',
  INTERMEDIATE_FHIR_SERVER_BASE: 'https://fhir.example.com'
}));

vi.mock('$lib/config/instance_config', () => ({
  INSTANCE_CONFIG: { advanced: true }
}));

import HealthChat from '$lib/components/app/HealthChat.svelte';

function buildService() {
  const fhirDataService = new FHIRDataService(fakeAuth());
  fhirDataService.addDatasetToUserResources(
    new ResourceCollection([
      {
        resourceType: 'Patient',
        id: 'patient-1',
        meta: {
          source: 'test-clinic',
          tag: [
            { system: CATEGORY_SYSTEM, code: 'provider-health-record' },
            { system: METHOD_SYSTEM, code: 'provider-health-record-sof' },
            { system: SOURCE_NAME_SYSTEM, code: 'Test Clinic' },
            { system: PLACEHOLDER_SYSTEM, code: 'placeholder-patient' }
          ]
        }
      },
      { resourceType: 'Condition', id: 'cond-1', code: { text: 'Hypertension' } }
    ] as any)
  );
  return fhirDataService;
}

function renderChat(
  fhirDataService = buildService(),
  options: { modeStore?: Writable<string>; chartScope?: WahsChartScope } = {}
) {
  const modeStore = options.modeStore ?? writable('normal');
  return {
    modeStore,
    ...render(HealthChat, {
      props: options.chartScope ? { chartScope: options.chartScope } : {},
      context: new Map<string, unknown>([
        ['authService', fakeAuth()],
        ['fhirDataService', fhirDataService],
        ['mode', modeStore]
      ])
    })
  };
}

// A minimal AI SDK data stream: one text part, then a finish part
function streamResponse(text: string) {
  return new Response(
    `0:${JSON.stringify(text)}\ne:{"finishReason":"stop","usage":{"promptTokens":1,"completionTokens":1},"isContinued":false}\nd:{"finishReason":"stop","usage":{"promptTokens":1,"completionTokens":1}}\n`,
    { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'x-vercel-ai-data-stream': 'v1' } }
  );
}

// Stubs fetch for the chat. The component GETs the endpoint on mount to learn the configured
// model and backends; that is answered here, and only the chat requests (POSTs) reach `respond`
// and are recorded in the returned spy.
function stubChatFetch(
  respond: () => Response,
  configOverride: Record<string, unknown> = { model: 'test-model' }
) {
  const posts = vi.fn((_url: string, _init?: RequestInit) => respond());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? posts(url, init)
        : new Response(JSON.stringify(configOverride), {
            headers: { 'Content-Type': 'application/json' }
          })
    )
  );
  return posts;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('HealthChat', () => {
  it('sends the question with a bearer token and the serialized record, then shows the answer', async () => {
    const fetch = stubChatFetch(() => streamResponse('You have **hypertension**.'));
    renderChat();

    const input = screen.getByLabelText('Ask about your health data');
    await fireEvent.input(input, { target: { value: 'What conditions do I have?' } });
    await fireEvent.click(screen.getByRole('button', { name: /Send/ }));

    expect(await screen.findByText('hypertension')).toBeInTheDocument();
    expect(screen.getByText('What conditions do I have?')).toBeInTheDocument();

    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('/api/health-chat');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer access-token-1');
    const body = JSON.parse(init?.body as string);
    expect(body.messages.at(-1)).toMatchObject({ role: 'user', content: 'What conditions do I have?' });
    expect(body.record).toContain('"id":"cond-1"');
    expect(body.record).not.toContain('placeholder-patient');
  });

  it('submits on Enter', async () => {
    const fetch = stubChatFetch(() => streamResponse('ok'));
    renderChat();

    const input = screen.getByLabelText('Ask about your health data');
    await fireEvent.input(input, { target: { value: 'Hi' } });
    await fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  });

  it('keeps Send disabled until there is a question', async () => {
    renderChat();

    expect(screen.getByRole('button', { name: /Send/ })).toBeDisabled();
  });

  it('shows the message from an error response', async () => {
    stubChatFetch(
      () => new Response(JSON.stringify({ message: 'Chat is not available right now' }), { status: 503 })
    );
    renderChat();

    await fireEvent.input(screen.getByLabelText('Ask about your health data'), { target: { value: 'Hi' } });
    await fireEvent.click(screen.getByRole('button', { name: /Send/ }));

    expect(await screen.findByText('Chat is not available right now')).toBeInTheDocument();
  });

  it('disables input while health data is still loading', () => {
    const fhirDataService = buildService();
    fhirDataService.loading.set(true);
    renderChat(fhirDataService);

    expect(screen.getByLabelText('Ask about your health data')).toBeDisabled();
    expect(screen.getByText(/Loading your health data/)).toBeInTheDocument();
  });

  it('hides testing controls in normal mode while routing through the default backend and chartScope', async () => {
    const fetch = stubChatFetch(() => streamResponse('Scoped answer'), {
      model: null,
      engineModel: 'wahs-26b',
      engineProfile: 'core-enriched',
      defaultBackend: 'wahs-engine',
      availableBackends: { gateway: true, 'wahs-engine': true }
    });
    renderChat(buildService(), {
      chartScope: {
        include_sources: ['UW Medicine'],
        exclude_resource_ids: ['MedicationRequest/censored-1']
      }
    });

    const input = screen.getByLabelText('Ask about your health data');
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(screen.queryByLabelText('Use WAHS Engine')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Profile')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Enable tool calls')).not.toBeInTheDocument();

    await fireEvent.input(input, { target: { value: 'Scoped question' } });
    await fireEvent.click(screen.getByRole('button', { name: /Send/ }));

    expect(await screen.findByText('Scoped answer')).toBeInTheDocument();
    await screen.findByRole('button', { name: /Send/ });
    expect(screen.getByText('Assistant')).toBeInTheDocument();
    const sent = JSON.parse(fetch.mock.calls[0][1]?.body as string);
    expect(sent.backend).toBe('wahs-engine');
    expect(sent.engineModel).toBe('wahs-26b');
    expect(sent.profile).toBe('core-enriched');
    expect(sent.record).toBeUndefined();
    expect(sent.chartScope).toEqual({
      include_sources: ['UW Medicine'],
      exclude_resource_ids: ['MedicationRequest/censored-1']
    });
  });

  it('reveals WAHS Engine, Profile, and Model controls in Advanced Mode and restores defaults on exit', async () => {
    const answers = ['Engine answer', 'Gateway answer', 'Default answer'];
    let turn = 0;
    const fetch = stubChatFetch(() => streamResponse(answers[turn++] ?? 'ok'), {
      model: null,
      engineModel: 'wahs-26b',
      engineProfile: 'core-enriched',
      defaultBackend: 'wahs-engine',
      availableBackends: { gateway: true, 'wahs-engine': true }
    });
    const modeStore = writable('advanced');
    renderChat(buildService(), { modeStore });

    const engineSwitch = await screen.findByLabelText('Use WAHS Engine');
    expect(engineSwitch).toBeChecked();
    expect(screen.queryByLabelText('Enable tool calls')).not.toBeInTheDocument();

    const profileSelect = screen.getByLabelText('Profile') as HTMLSelectElement;
    const engineModelSelect = screen.getByLabelText('Model') as HTMLSelectElement;
    expect(profileSelect.value).toBe('core-enriched');
    expect(engineModelSelect.value).toBe('wahs-26b');

    await fireEvent.change(profileSelect, { target: { value: 'baseline' } });
    await fireEvent.change(engineModelSelect, { target: { value: 'wahs-12b' } });

    const input = screen.getByLabelText('Ask about your health data');
    await fireEvent.input(input, { target: { value: 'Engine question' } });
    await fireEvent.click(screen.getByRole('button', { name: /Send/ }));

    expect(await screen.findByText('Engine answer')).toBeInTheDocument();
    await waitFor(() => expect(engineSwitch).not.toBeDisabled());
    const engineBody = JSON.parse(fetch.mock.calls[0][1]?.body as string);
    expect(engineBody.backend).toBe('wahs-engine');
    expect(engineBody.engineModel).toBe('wahs-12b');
    expect(engineBody.profile).toBe('baseline');
    expect(engineBody.record).toBeUndefined();
    expect(screen.getByText('wahs-12b (baseline)')).toBeInTheDocument();

    await fireEvent.click(engineSwitch);
    expect(engineSwitch).not.toBeChecked();
    expect(screen.getByLabelText('Enable tool calls')).not.toBeDisabled();
    expect(screen.queryByLabelText('Profile')).not.toBeInTheDocument();
    const modelSelect = screen.getByLabelText('Model') as HTMLSelectElement;
    await fireEvent.change(modelSelect, { target: { value: 'gemma4:26b' } });

    await fireEvent.input(input, { target: { value: 'Direct question' } });
    await fireEvent.click(screen.getByRole('button', { name: /Send/ }));

    expect(await screen.findByText('Gateway answer')).toBeInTheDocument();
    await screen.findByRole('button', { name: /Send/ });
    expect(fetch).toHaveBeenCalledTimes(2);
    const gatewayBody = JSON.parse(fetch.mock.calls[1][1]?.body as string);
    expect(gatewayBody.backend).toBe('gateway');
    expect(gatewayBody.model).toBe('gemma4:26b');
    expect(gatewayBody.record).toContain('"id":"cond-1"');

    // Leaving Advanced Mode hides controls and restores server defaults
    modeStore.set('normal');
    await waitFor(() => expect(screen.queryByLabelText('Use WAHS Engine')).not.toBeInTheDocument());
    await fireEvent.input(input, { target: { value: 'Back to default' } });
    await fireEvent.click(screen.getByRole('button', { name: /Send/ }));
    expect(await screen.findByText('Default answer')).toBeInTheDocument();
    await screen.findByRole('button', { name: /Send/ });
    expect(fetch).toHaveBeenCalledTimes(3);
    const resetBody = JSON.parse(fetch.mock.calls[2][1]?.body as string);
    expect(resetBody.backend).toBe('wahs-engine');
    expect(resetBody.engineModel).toBe('wahs-26b');
    expect(resetBody.profile).toBe('core-enriched');
    expect(resetBody.record).toBeUndefined();
  });
});
