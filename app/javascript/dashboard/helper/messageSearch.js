/**
 * Busca de texto dentro de UMA conversa aberta (ChatMundi). Tudo client-side,
 * sobre as mensagens já carregadas no Vuex.
 *
 * A comparação ignora maiúsculas e acentos ("nao" acha "Não"), porque o
 * atendente digita rápido e sem acento. Por isso o destaque não usa o
 * `highlightContent` de useMessageFormatter: ele compara com acento e converte
 * a mensagem para texto puro, o que apagaria negrito, links e quebras de linha
 * da bolha. Aqui o destaque é aplicado só nos nós de texto do HTML já
 * formatado.
 */

const COMBINING_MARKS = /[\u0300-\u036f]/g;

const foldChar = char =>
  char.normalize('NFD').replace(COMBINING_MARKS, '').toLowerCase();

/**
 * Dobra o texto (minúsculo, sem acento) guardando, para cada caractere do
 * resultado, o índice (UTF-16) do caractere original. O último item do mapa é
 * o tamanho do texto original, para fechar o intervalo de um match no fim.
 */
const foldWithMap = (text = '') => {
  let folded = '';
  const map = [];
  let offset = 0;
  // for...of percorre por code point: emoji (2 unidades UTF-16) vira 1 passo.
  // eslint-disable-next-line no-restricted-syntax
  for (const char of text) {
    const foldedChar = foldChar(char);
    for (let i = 0; i < foldedChar.length; i += 1) map.push(offset);
    folded += foldedChar;
    offset += char.length;
  }
  map.push(offset);
  return { folded, map };
};

/** Texto minúsculo e sem acento. */
export const foldText = (text = '') => foldWithMap(text || '').folded;

/** Termo pronto para comparar: sem espaços nas pontas, minúsculo, sem acento. */
export const normalizeSearchQuery = (query = '') =>
  foldText((query || '').trim());

/**
 * Intervalos [start, end) do texto original onde o termo aparece, sem
 * sobreposição. `query` é o termo cru digitado pelo usuário.
 */
export const findTextMatches = (text, query) => {
  const term = normalizeSearchQuery(query);
  if (!text || !term) return [];

  const { folded, map } = foldWithMap(text);
  const ranges = [];
  let from = folded.indexOf(term);
  while (from !== -1) {
    ranges.push({ start: map[from], end: map[from + term.length] });
    from = folded.indexOf(term, from + term.length);
  }
  return ranges;
};

/**
 * Ids, em ordem cronológica (a mesma do array do Vuex), das mensagens cujo
 * conteúdo contém o termo.
 */
export const findMatchingMessageIds = (messages = [], query = '') => {
  const term = normalizeSearchQuery(query);
  if (!term) return [];

  return messages
    .filter(
      message => message?.content && foldText(message.content).includes(term)
    )
    .map(message => message.id);
};

/**
 * Envolve cada ocorrência do termo, só nos nós de texto do HTML, em
 * `<mark class="...">`. Tags e atributos (ex.: href de link) nunca são
 * alterados. O resultado continua passando pelo v-dompurify-html da bolha.
 */
export const highlightHtml = (html, query, className = '') => {
  if (!html || !normalizeSearchQuery(query)) return html;

  // <template> não executa scripts nem carrega imagens ao fazer parse.
  const template = document.createElement('template');
  template.innerHTML = html;

  const walker = document.createTreeWalker(
    template.content,
    NodeFilter.SHOW_TEXT
  );
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);

  let changed = false;
  textNodes.forEach(node => {
    const text = node.nodeValue;
    const ranges = findTextMatches(text, query);
    if (!ranges.length) return;

    const fragment = document.createDocumentFragment();
    let cursor = 0;
    ranges.forEach(({ start, end }) => {
      if (start > cursor) {
        fragment.appendChild(
          document.createTextNode(text.slice(cursor, start))
        );
      }
      const mark = document.createElement('mark');
      if (className) mark.className = className;
      mark.textContent = text.slice(start, end);
      fragment.appendChild(mark);
      cursor = end;
    });
    if (cursor < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(cursor)));
    }
    node.replaceWith(fragment);
    changed = true;
  });

  return changed ? template.innerHTML : html;
};
