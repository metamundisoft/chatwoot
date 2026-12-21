<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDebounceFn } from '@vueuse/core';
import NextButton from 'dashboard/components-next/button/Button.vue';
import Spinner from 'dashboard/components-next/spinner/Spinner.vue';
import { useConversationMessageSearch } from 'dashboard/composables/useConversationMessageSearch';
import { findMatchingMessageIds } from 'dashboard/helper/messageSearch';

const props = defineProps({
  // Mesmas mensagens que a lista renderiza (já sem duplicadas do WhatsApp).
  messages: { type: Array, default: () => [] },
  allMessagesLoaded: { type: Boolean, default: false },
  // Carrega a página anterior do histórico; resolve quando terminar.
  loadOlderMessages: { type: Function, required: true },
});

const emit = defineEmits(['navigate']);

/**
 * Quantas páginas antigas buscar por clique antes de parar. Evita varrer um
 * histórico enorme sem o usuário pedir: se não achar, a seta "mais antigo"
 * continua habilitada para buscar mais.
 */
const MAX_PAGES_PER_SEARCH = 5;
const DEBOUNCE_MS = 250;

const { t } = useI18n();
const search = useConversationMessageSearch();

const inputRef = ref(null);
const inputValue = ref(search.query.value);
const currentIndex = ref(-1);
const isSearchingOlder = ref(false);

const matches = computed(() =>
  findMatchingMessageIds(props.messages, search.query.value)
);
const hasQuery = computed(() => !!search.query.value.trim());
const hasMatches = computed(() => matches.value.length > 0);

const canGoOlder = computed(
  () =>
    hasQuery.value &&
    !isSearchingOlder.value &&
    (currentIndex.value > 0 || !props.allMessagesLoaded)
);
const canGoNewer = computed(
  () =>
    hasMatches.value &&
    currentIndex.value >= 0 &&
    currentIndex.value < matches.value.length - 1
);

const statusText = computed(() => {
  if (!hasQuery.value) return '';
  if (hasMatches.value && currentIndex.value >= 0) {
    return t('CONVERSATION.MESSAGE_SEARCH.COUNTER', {
      current: currentIndex.value + 1,
      total: matches.value.length,
    });
  }
  if (isSearchingOlder.value) return t('CONVERSATION.MESSAGE_SEARCH.SEARCHING');
  if (props.allMessagesLoaded)
    return t('CONVERSATION.MESSAGE_SEARCH.NO_RESULTS');
  return t('CONVERSATION.MESSAGE_SEARCH.NO_RESULTS_LOADED');
});

const select = index => {
  const messageId = matches.value[index];
  if (messageId === undefined) return;
  currentIndex.value = index;
  search.activeMessageId.value = messageId;
  emit('navigate', messageId);
};

const resetSelection = () => {
  currentIndex.value = -1;
  search.activeMessageId.value = null;
};

/**
 * Carrega páginas antigas até aparecer um resultado mais antigo que o mais
 * antigo já conhecido, o histórico acabar ou atingir o limite de páginas.
 */
const searchOlder = async () => {
  if (isSearchingOlder.value || props.allMessagesLoaded) return;

  const query = search.query.value;
  const oldestKnownMatch = matches.value[0];
  const foundOlder = () =>
    matches.value.length > 0 && matches.value[0] !== oldestKnownMatch;

  isSearchingOlder.value = true;
  try {
    for (let page = 0; page < MAX_PAGES_PER_SEARCH; page += 1) {
      if (props.allMessagesLoaded) break;
      const countBefore = props.messages.length;
      // Páginas em sequência: cada uma depende do id mais antigo da anterior.
      // eslint-disable-next-line no-await-in-loop
      await props.loadOlderMessages();
      // eslint-disable-next-line no-await-in-loop
      await nextTick();
      // Nada novo (erro de rede ou outra carga em andamento): não insiste.
      if (props.messages.length === countBefore) break;
      if (foundOlder()) break;
    }
  } finally {
    isSearchingOlder.value = false;
  }

  // O termo mudou durante a carga: a nova busca já cuidou da seleção.
  if (query !== search.query.value || !foundOlder()) return;

  const anchor =
    oldestKnownMatch === undefined
      ? matches.value.length
      : matches.value.indexOf(oldestKnownMatch);
  select(anchor - 1);
};

const goOlder = () => {
  if (!canGoOlder.value) return;
  if (currentIndex.value > 0) {
    select(currentIndex.value - 1);
    return;
  }
  searchOlder();
};

const goNewer = () => {
  if (canGoNewer.value) select(currentIndex.value + 1);
};

const onEnter = event => (event.shiftKey ? goNewer() : goOlder());

// Termo novo: começa no resultado mais recente (perto de onde o atendente
// está lendo); sem resultado no que já está carregado, busca no histórico.
watch(
  () => search.query.value,
  () => {
    resetSelection();
    if (!hasQuery.value) return;
    if (hasMatches.value) {
      select(matches.value.length - 1);
    } else {
      searchOlder();
    }
  }
);

// A lista mudou (mensagem nova chegando ou página antiga carregada): mantém o
// resultado atual pelo id, não pela posição.
watch(matches, newMatches => {
  const activeId = search.activeMessageId.value;
  if (activeId === null) return;
  const index = newMatches.indexOf(activeId);
  if (index === -1) {
    resetSelection();
  } else {
    currentIndex.value = index;
  }
});

const commitQuery = useDebounceFn(value => {
  search.query.value = value;
}, DEBOUNCE_MS);
watch(inputValue, value => commitQuery(value));

onMounted(() => inputRef.value?.focus());

defineExpose({ goOlder, goNewer });
</script>

<template>
  <div
    class="flex items-center gap-2 mx-2 mt-2 px-2 py-1.5 rounded-lg border border-n-weak bg-n-solid-2"
    role="search"
  >
    <span class="i-lucide-search size-4 text-n-slate-10 flex-shrink-0" />
    <input
      ref="inputRef"
      v-model="inputValue"
      type="text"
      class="flex-1 min-w-0 !mb-0 !p-0 !border-0 !outline-none !shadow-none bg-transparent text-sm text-n-slate-12 placeholder:text-n-slate-10 reset-base"
      :placeholder="$t('CONVERSATION.MESSAGE_SEARCH.PLACEHOLDER')"
      :aria-label="$t('CONVERSATION.MESSAGE_SEARCH.PLACEHOLDER')"
      data-test-id="message-search-input"
      @keydown.enter.prevent="onEnter"
      @keydown.esc.prevent="search.close()"
    />
    <Spinner v-if="isSearchingOlder" :size="14" class="text-n-slate-10" />
    <span
      v-if="statusText"
      class="text-xs text-n-slate-11 whitespace-nowrap"
      data-test-id="message-search-status"
    >
      {{ statusText }}
    </span>
    <NextButton
      v-tooltip="$t('CONVERSATION.MESSAGE_SEARCH.OLDER')"
      xs
      ghost
      slate
      icon="i-lucide-chevron-up"
      :aria-label="$t('CONVERSATION.MESSAGE_SEARCH.OLDER')"
      :disabled="!canGoOlder"
      data-test-id="message-search-older"
      @click="goOlder"
    />
    <NextButton
      v-tooltip="$t('CONVERSATION.MESSAGE_SEARCH.NEWER')"
      xs
      ghost
      slate
      icon="i-lucide-chevron-down"
      :aria-label="$t('CONVERSATION.MESSAGE_SEARCH.NEWER')"
      :disabled="!canGoNewer"
      data-test-id="message-search-newer"
      @click="goNewer"
    />
    <NextButton
      v-tooltip="$t('CONVERSATION.MESSAGE_SEARCH.CLOSE')"
      xs
      ghost
      slate
      icon="i-lucide-x"
      :aria-label="$t('CONVERSATION.MESSAGE_SEARCH.CLOSE')"
      data-test-id="message-search-close"
      @click="search.close()"
    />
  </div>
</template>
