import { computed, defineComponent, h, ref } from 'vue';
import { mount } from '@vue/test-utils';
import VueDOMPurifyHTML from 'vue-dompurify-html';
import { domPurifyConfig } from 'shared/helpers/HTMLSanitizer.js';
import FormattedContent from '../FormattedContent.vue';
import { provideMessageContext } from '../../../provider.js';
import { provideConversationMessageSearch } from 'dashboard/composables/useConversationMessageSearch';
import { MESSAGE_VARIANTS } from '../../../constants';

/** Monta a bolha como dentro de <Message>, opcionalmente num ConversationBox. */
const mountContent = ({ content, id = 1, withSearch = true } = {}) => {
  let search = null;
  const Host = defineComponent({
    setup() {
      if (withSearch) search = provideConversationMessageSearch();
      provideMessageContext({
        id: ref(id),
        variant: computed(() => MESSAGE_VARIANTS.USER),
      });
      return () => h(FormattedContent, { content });
    },
  });
  // Sanitizador real do app: garante que o <mark class> sobrevive ao DOMPurify.
  const wrapper = mount(Host, {
    global: { plugins: [[VueDOMPurifyHTML, domPurifyConfig]] },
  });
  return { wrapper, search: () => search };
};

describe('FormattedContent – busca na conversa', () => {
  it('sem termo, renderiza como antes (sem <mark>)', () => {
    const { wrapper } = mountContent({ content: 'Segue a **passagem**' });
    expect(wrapper.find('mark').exists()).toBe(false);
    expect(wrapper.find('strong').text()).toBe('passagem');
  });

  it('com termo, destaca sem perder a formatação', async () => {
    const { wrapper, search } = mountContent({
      content: 'Segue a **passagem**',
    });
    search().query.value = 'PASSAGEM';
    await wrapper.vm.$nextTick();

    const mark = wrapper.find('strong mark');
    expect(mark.text()).toBe('passagem');
    expect(mark.classes()).toEqual(['message-search-match']);
  });

  it('a mensagem do resultado atual recebe o destaque ativo', async () => {
    const { wrapper, search } = mountContent({ content: 'voo', id: 7 });
    search().query.value = 'voo';
    search().activeMessageId.value = 7;
    await wrapper.vm.$nextTick();

    expect(wrapper.find('mark').classes()).toContain(
      'message-search-match--active'
    );
  });

  it('fora do ConversationBox (sem provider) não tenta destacar', () => {
    const { wrapper } = mountContent({ content: 'voo', withSearch: false });
    expect(wrapper.text()).toBe('voo');
    expect(wrapper.find('mark').exists()).toBe(false);
  });
});
