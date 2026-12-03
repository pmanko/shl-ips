import type { PageServerLoad } from './$types';
import {
  availableHealthChatBackends,
  defaultHealthChatBackend
} from '$lib/server/healthChatBackend';

export const load: PageServerLoad = async () => ({
  healthChat: {
    defaultBackend: defaultHealthChatBackend(),
    availableBackends: availableHealthChatBackends()
  }
});
