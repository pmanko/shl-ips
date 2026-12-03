<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';

  onMount(() => {
    goto('/data/manage?tab=chat', { replaceState: true });
  });
</script>
