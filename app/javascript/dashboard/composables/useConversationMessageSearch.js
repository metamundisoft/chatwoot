import { inject, provide, ref } from 'vue';

const ConversationMessageSearchKey = Symbol('ConversationMessageSearch');

/**
 * Estado da busca dentro da conversa aberta. ConversationHeader (lupa) e
 * MessagesView (barra + lista) são irmãos dentro de ConversationBox, e o
 * destaque é feito lá embaixo, na bolha (FormattedContent): por isso o estado
 * é criado no ConversationBox e distribuído por provide/inject, sem passar
 * props por MessageList/Message.
 *
 * - isOpen: barra de busca visível.
 * - query: termo aplicado (já com debounce); vazio = nada destacado.
 * - activeMessageId: mensagem do resultado atual (destaque mais forte).
 */
export const createConversationMessageSearch = () => {
  const isOpen = ref(false);
  const query = ref('');
  const activeMessageId = ref(null);

  const open = () => {
    isOpen.value = true;
  };

  const close = () => {
    isOpen.value = false;
    query.value = '';
    activeMessageId.value = null;
  };

  const toggle = () => (isOpen.value ? close() : open());

  return { isOpen, query, activeMessageId, open, close, toggle };
};

export const provideConversationMessageSearch = () => {
  const search = createConversationMessageSearch();
  provide(ConversationMessageSearchKey, search);
  return search;
};

/** null fora de um ConversationBox: quem usa deve tratar a busca como ausente. */
export const useConversationMessageSearch = () =>
  inject(ConversationMessageSearchKey, null);
