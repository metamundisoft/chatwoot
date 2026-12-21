import {
  findMatchingMessageIds,
  findTextMatches,
  foldText,
  highlightHtml,
  normalizeSearchQuery,
} from '../messageSearch';

describe('messageSearch', () => {
  describe('foldText / normalizeSearchQuery', () => {
    it('ignora maiúsculas e acentos', () => {
      expect(foldText('Não ÇÃO Élan')).toBe('nao cao elan');
      expect(normalizeSearchQuery('  Passagem  ')).toBe('passagem');
      expect(normalizeSearchQuery('   ')).toBe('');
      expect(foldText(null)).toBe('');
    });
  });

  describe('findTextMatches', () => {
    it('devolve os intervalos no texto original, sem sobreposição', () => {
      const text = 'Não sei, NAO quero';
      const ranges = findTextMatches(text, 'nao');
      expect(ranges.map(({ start, end }) => text.slice(start, end))).toEqual([
        'Não',
        'NAO',
      ]);
      expect(findTextMatches('aaaa', 'aa')).toHaveLength(2);
    });

    it('mantém os índices certos depois de emoji', () => {
      const text = '😀 voo confirmado';
      const [range] = findTextMatches(text, 'voo');
      expect(text.slice(range.start, range.end)).toBe('voo');
    });

    it('termo vazio ou texto vazio não acha nada', () => {
      expect(findTextMatches('algo', '  ')).toEqual([]);
      expect(findTextMatches('', 'algo')).toEqual([]);
    });
  });

  describe('findMatchingMessageIds', () => {
    const messages = [
      { id: 1, content: 'Bom dia, tudo bem?' },
      { id: 2, content: null, attachments: [{}] },
      { id: 3, content: 'Segue a passagem de São Paulo' },
      { id: 4, content: 'PASSAGEM emitida' },
    ];

    it('devolve os ids em ordem cronológica', () => {
      expect(findMatchingMessageIds(messages, 'passagem')).toEqual([3, 4]);
      expect(findMatchingMessageIds(messages, 'sao paulo')).toEqual([3]);
    });

    it('termo vazio não lista nada', () => {
      expect(findMatchingMessageIds(messages, '')).toEqual([]);
      expect(findMatchingMessageIds(messages, '   ')).toEqual([]);
    });
  });

  describe('highlightHtml', () => {
    it('envolve as ocorrências em <mark> com a classe', () => {
      expect(highlightHtml('<p>Não e nao</p>', 'nao', 'hit')).toBe(
        '<p><mark class="hit">Não</mark> e <mark class="hit">nao</mark></p>'
      );
    });

    it('preserva formatação e nunca altera atributos', () => {
      const html =
        '<p><strong>Voo</strong> em <a href="https://voo.example/voo">link do voo</a></p>';
      const result = highlightHtml(html, 'voo', 'hit');
      expect(result).toBe(
        '<p><strong><mark class="hit">Voo</mark></strong> em <a href="https://voo.example/voo">link do <mark class="hit">voo</mark></a></p>'
      );
    });

    it('escapa o texto do match (não injeta HTML)', () => {
      const result = highlightHtml('<p>a &lt;b&gt; c</p>', '<b>', 'hit');
      expect(result).toBe('<p>a <mark class="hit">&lt;b&gt;</mark> c</p>');
    });

    it('devolve o HTML intacto sem termo ou sem match', () => {
      const html = '<p>Olá</p>';
      expect(highlightHtml(html, '', 'hit')).toBe(html);
      expect(highlightHtml(html, 'xyz', 'hit')).toBe(html);
    });
  });
});
