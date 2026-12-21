<script setup>
import { computed } from 'vue';
import { useMessageContext } from '../../provider.js';

import MessageFormatter from 'shared/helpers/MessageFormatter.js';
import { MESSAGE_VARIANTS } from '../../constants';
import { useConversationMessageSearch } from 'dashboard/composables/useConversationMessageSearch';
import { highlightHtml } from 'dashboard/helper/messageSearch';

const props = defineProps({
  content: {
    type: String,
    required: true,
  },
});

const { variant, id } = useMessageContext();

// Busca dentro da conversa: null fora do ConversationBox (sem destaque).
const messageSearch = useConversationMessageSearch();

const baseContent = computed(() => {
  if (variant.value === MESSAGE_VARIANTS.ACTIVITY) {
    return props.content;
  }

  return new MessageFormatter(props.content).formattedMessage;
});

const formattedContent = computed(() => {
  const query = messageSearch?.query.value;
  if (!query) return baseContent.value;

  const isActive = messageSearch.activeMessageId.value === id?.value;
  const className = isActive
    ? 'message-search-match message-search-match--active'
    : 'message-search-match';
  return highlightHtml(baseContent.value, query, className);
});
</script>

<template>
  <span
    v-dompurify-html="formattedContent"
    class="prose prose-bubble [&_.message-search-match]:bg-n-amber-5 [&_.message-search-match]:text-inherit [&_.message-search-match]:rounded-sm [&_.message-search-match--active]:bg-n-amber-9 [&_.message-search-match--active]:text-black"
  />
</template>
