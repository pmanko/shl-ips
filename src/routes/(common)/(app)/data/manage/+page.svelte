<script lang="ts">
  import { page } from '$app/stores';
  import DataSummary from '$lib/components/app/DataSummary.svelte';
  import ManageData from '$lib/components/app/ManageData.svelte';
  import FilterBar from '$lib/components/app/FilterBar.svelte';
  import HealthChat from '$lib/components/app/HealthChat.svelte';
  import { INSTANCE_CONFIG } from '$lib/config/instance_config';
  import type { PageData } from './$types';
  import {
    TabContent,
    TabPane
  } from '@sveltestrap/sveltestrap';

  export let data: Partial<PageData> = {};
  $: initialTab = $page.url.searchParams.get('tab') || 'data';
</script>

<svelte:head>
  <title>Review - {INSTANCE_CONFIG.title}</title> 
</svelte:head>

<h4>Review Health Data</h4>
<p>
  View and manage your imported health data.
</p>
<TabContent>
  <TabPane tabId="data" active={initialTab !== 'sources' && initialTab !== 'chat'} class="py-3">
    <span slot="tab">My Health Data</span>
    <FilterBar class="mb-3" />
    <DataSummary summary={true} />
  </TabPane>
  <TabPane tabId="sources" active={initialTab === 'sources'} class="py-3">
    <span slot="tab">My Imports</span>
    <ManageData />
  </TabPane>
  <TabPane tabId="chat" active={initialTab === 'chat'} class="py-3">
    <span slot="tab">Ask About My Data</span>
    <HealthChat
      defaultBackend={data?.healthChat?.defaultBackend ?? 'gateway'}
      availableBackends={data?.healthChat?.availableBackends ?? { gateway: true, 'wahs-engine': false }}
    />
  </TabPane>
</TabContent>
