import { defineComponent, h, nextTick, ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import MessageSearchBar from '../MessageSearchBar.vue';
import { provideConversationMessageSearch } from 'dashboard/composables/useConversationMessageSearch';

const msg = (id, content) => ({ id, content });

/**
 * Monta a barra dentro de um "ConversationBox" mínimo que fornece o estado,
 * com as mensagens num ref para simular páginas antigas chegando.
 */
const mountBar = ({ messages, allLoaded = false, olderPages = [] } = {}) => {
  const state = {
    messages: ref(messages),
    allLoaded: ref(allLoaded),
    search: null,
  };
  const loadOlderMessages = vi.fn(async () => {
    const page = olderPages.shift();
    if (!page || !page.length) {
      state.allLoaded.value = true;
      return;
    }
    state.messages.value = [...page, ...state.messages.value];
  });

  const Host = defineComponent({
    setup() {
      state.search = provideConversationMessageSearch();
      state.search.open();
      return () =>
        h(MessageSearchBar, {
          messages: state.messages.value,
          allMessagesLoaded: state.allLoaded.value,
          loadOlderMessages,
          onNavigate: id => state.navigated.push(id),
        });
    },
  });
  state.navigated = [];
  const wrapper = mount(Host);
  return { wrapper, state, loadOlderMessages };
};

const status = wrapper =>
  wrapper.find('[data-test-id="message-search-status"]').text();
const click = (wrapper, name) =>
  wrapper.find(`[data-test-id="message-search-${name}"]`).trigger('click');

const search = async (state, query) => {
  state.search.query.value = query;
  await flushPromises();
};

describe('MessageSearchBar', () => {
  const messages = [
    msg(1, 'Bom dia'),
    msg(2, 'Segue a passagem'),
    msg(3, 'ok'),
    msg(4, 'Passagem emitida'),
  ];

  it('aplica o termo digitado depois do debounce e começa no resultado mais recente', async () => {
    const { wrapper, state } = mountBar({ messages, allLoaded: true });
    await wrapper.find('input').setValue('passagem');
    expect(state.search.query.value).toBe('');

    await new Promise(resolve => {
      setTimeout(resolve, 300);
    });
    await flushPromises();

    expect(state.search.query.value).toBe('passagem');
    expect(state.search.activeMessageId.value).toBe(4);
    expect(state.navigated).toEqual([4]);
    expect(status(wrapper)).toBe('2 of 2');
  });

  it('navega entre resultados pelos botões e pelo Enter/Shift+Enter', async () => {
    const { wrapper, state } = mountBar({ messages, allLoaded: true });
    await search(state, 'passagem');

    await click(wrapper, 'older');
    expect(state.search.activeMessageId.value).toBe(2);
    expect(status(wrapper)).toBe('1 of 2');
    // No mais antigo, com o histórico todo carregado, não há para onde ir.
    expect(
      wrapper
        .find('[data-test-id="message-search-older"]')
        .attributes('disabled')
    ).toBeDefined();

    await wrapper
      .find('input')
      .trigger('keydown', { key: 'Enter', shiftKey: true });
    expect(state.search.activeMessageId.value).toBe(4);

    await wrapper.find('input').trigger('keydown', { key: 'Enter' });
    expect(state.search.activeMessageId.value).toBe(2);
    expect(state.navigated).toEqual([4, 2, 4, 2]);
  });

  it('sem resultado no que está carregado, busca no histórico e para ao achar', async () => {
    const { wrapper, state, loadOlderMessages } = mountBar({
      messages: [msg(10, 'oi'), msg(11, 'tudo bem')],
      olderPages: [
        [msg(8, 'nada aqui')],
        [msg(5, 'O voucher do hotel')],
        [msg(1, 'voucher antigo')],
      ],
    });
    await search(state, 'voucher');

    expect(loadOlderMessages).toHaveBeenCalledTimes(2);
    expect(state.search.activeMessageId.value).toBe(5);
    expect(state.navigated).toEqual([5]);
    expect(status(wrapper)).toBe('1 of 1');

    // "Mais antigo" no primeiro resultado continua buscando para trás.
    await click(wrapper, 'older');
    await flushPromises();
    expect(state.search.activeMessageId.value).toBe(1);
    expect(status(wrapper)).toBe('1 of 2');
  });

  it('para no limite de páginas por busca e deixa o usuário continuar', async () => {
    const pages = Array.from({ length: 7 }, (_, i) => [
      msg(100 - i, 'sem termo'),
    ]);
    const { wrapper, state, loadOlderMessages } = mountBar({
      messages: [msg(200, 'oi')],
      olderPages: pages,
    });
    await search(state, 'voucher');

    expect(loadOlderMessages).toHaveBeenCalledTimes(5);
    expect(status(wrapper)).toBe('No results in loaded messages');
    expect(
      wrapper
        .find('[data-test-id="message-search-older"]')
        .attributes('disabled')
    ).toBeUndefined();

    await click(wrapper, 'older');
    await flushPromises();
    // Mais 2 páginas e o histórico acaba (a 8ª chamada devolve vazio).
    expect(loadOlderMessages).toHaveBeenCalledTimes(8);
    expect(status(wrapper)).toBe('No results');
  });

  it('mantém o resultado atual quando chega mensagem nova que também bate', async () => {
    const { wrapper, state } = mountBar({ messages, allLoaded: true });
    await search(state, 'passagem');
    await click(wrapper, 'older');
    expect(status(wrapper)).toBe('1 of 2');

    state.messages.value = [...state.messages.value, msg(5, 'outra passagem')];
    await nextTick();
    expect(state.search.activeMessageId.value).toBe(2);
    expect(status(wrapper)).toBe('1 of 3');
  });

  it('Esc e o botão fechar encerram a busca e limpam o termo', async () => {
    const { wrapper, state } = mountBar({ messages, allLoaded: true });
    await search(state, 'passagem');
    await wrapper.find('input').trigger('keydown', { key: 'Escape' });
    expect(state.search.isOpen.value).toBe(false);
    expect(state.search.query.value).toBe('');

    state.search.open();
    await search(state, 'ok');
    await click(wrapper, 'close');
    expect(state.search.isOpen.value).toBe(false);
    expect(state.search.activeMessageId.value).toBeNull();
  });
});
