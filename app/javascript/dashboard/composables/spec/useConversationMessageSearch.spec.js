import { defineComponent, h } from 'vue';
import { mount } from '@vue/test-utils';
import {
  createConversationMessageSearch,
  provideConversationMessageSearch,
  useConversationMessageSearch,
} from '../useConversationMessageSearch';

describe('useConversationMessageSearch', () => {
  it('abre, alterna e, ao fechar, limpa termo e resultado atual', () => {
    const search = createConversationMessageSearch();
    expect(search.isOpen.value).toBe(false);

    search.toggle();
    expect(search.isOpen.value).toBe(true);

    search.query.value = 'voo';
    search.activeMessageId.value = 10;
    search.toggle();
    expect(search.isOpen.value).toBe(false);
    expect(search.query.value).toBe('');
    expect(search.activeMessageId.value).toBeNull();
  });

  it('descendentes recebem o mesmo estado; fora do provider é null', () => {
    let provided;
    let injected;
    const Child = defineComponent({
      setup() {
        injected = useConversationMessageSearch();
        return () => h('div');
      },
    });
    const Parent = defineComponent({
      setup() {
        provided = provideConversationMessageSearch();
        return () => h(Child);
      },
    });

    mount(Parent);
    expect(injected).toBe(provided);

    let orphan = 'unset';
    mount(
      defineComponent({
        setup() {
          orphan = useConversationMessageSearch();
          return () => h('div');
        },
      })
    );
    expect(orphan).toBeNull();
  });
});
