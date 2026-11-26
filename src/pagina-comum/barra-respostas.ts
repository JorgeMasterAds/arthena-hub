import { ipcRenderer } from 'electron';
import { aplicarVariaveis, ehDigitacaoDeAtalho, respostasDoAtalho } from '../core/respostas';
import type { RespostaPronta } from '../core/tipos';
import { criarAnfitriao, criarElemento } from '../whatsapp/injecao/dom';
import type { ResultadoInsercao } from './insercao';
import { acaoDaTecla } from './teclado-respostas';

/**
 * Lista do atalho "/" na caixa de digitação de uma conversa (WhatsApp Web e Direct do Instagram). Quando a caixa tem só
 * "/" (ou "/" seguido de letras, sem espaço), abre uma lista acima dela com as respostas prontas cujo atalho começa
 * assim. Enter, Tab ou clique põe a resposta na caixa, no lugar do atalho, com as variáveis trocadas (como o botão Az
 * faz). Nunca envia: o envio continua sendo um clique da pessoa.
 *
 * Enquanto a lista tem itens, as setas, Enter, Tab e Esc são da lista. Essas teclas são tratadas na fase de captura e
 * não chegam à página, que enviaria a mensagem no Enter.
 *
 * O que muda de uma página para outra fica em ConfiguracaoBarraRespostas. Uma lista por página.
 */

/** O que muda entre as páginas: onde está a caixa, como ler e trocar o texto, e qual canal pedir as respostas. */
export interface ConfiguracaoBarraRespostas {
  /** Papel do anfitrião na página (atributo data-arthena). Cada página usa o seu. */
  papel: string;
  /** Canal de pedido ao processo principal que devolve as respostas e o nome da conta. */
  canalListar: string;
  /** Quando a lista pode abrir e capturar teclas. Fora disso (outra rota, por exemplo), não captura nada. */
  valeAgora: () => boolean;
  /** Caixa de digitação da conversa aberta, ou null quando não há. */
  encontrarCaixa: () => HTMLElement | null;
  /** Texto da caixa, como a lista o lê para achar o atalho. */
  lerTexto: (caixa: HTMLElement) => string;
  /** Nome do contato para {nome} e {primeiro_nome}. Null quando a página não o lê. */
  lerNomeDoContato: () => string | null;
  /** Põe o texto na caixa no lugar do atalho, sem enviar. O resultado diz se deu certo. */
  substituirTexto: (texto: string) => Promise<ResultadoInsercao>;
  /** Mensagem mostrada quando a inserção lança erro inesperado. */
  falhaNaCaixa: string;
}

/** Tempo que um aviso de falha fica na lista, em milissegundos. */
const TEMPO_AVISO_MS = 4000;
/** Largura da lista, em pixels. Nunca passa da largura da janela. */
const LARGURA_LISTA_PX = 360;

/** Estilo inline do anfitrião: sem herança da página, escondido até haver o que mostrar, sobre a página. */
const ESTILO_ANFITRIAO_BARRA =
  'all: initial; display: none; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483000;';

/** Folha de estilo dentro do Shadow DOM. Tema escuro fixo. */
const FOLHA_BARRA = `
*, *::before, *::after { box-sizing: border-box; }

.lista {
  position: fixed;
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: min(320px, calc(100vh - 96px));
  overflow-y: auto;
  padding: 6px;
  border-radius: 10px;
  background: #1d1f1f;
  color: #fafafa;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
  font: 400 14px/1.35 "Segoe UI", Arial, sans-serif;
}

.item {
  padding: 8px 10px;
  border-radius: 6px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  cursor: pointer;
}

.item[aria-selected="true"] {
  background: #2c3131;
}

.atalho {
  font-weight: 600;
}

.aviso {
  padding: 8px 10px;
  white-space: normal;
}
`;

/** Respostas e o nome da conta, como o processo principal os envia pelo canal de listagem. */
interface DadosDaLista {
  respostas: RespostaPronta[];
  meuNome: string;
}

/** Configuração da página. Definida uma vez, em iniciarListaDeRespostas. */
let configuracao: ConfiguracaoBarraRespostas;
let anfitriao: HTMLElement | null = null;
let lista: HTMLElement | null = null;
/** Última lista recebida do processo principal. Atualizada cada vez que a lista abre. */
let cache: DadosDaLista = { respostas: [], meuNome: '' };
/** A caixa está com um atalho em digitação. Quando isso começa, a lista abre e pede as respostas de novo. */
let digitando = false;
/** Itens na tela. Vazio quando a lista está fechada ou mostra só um aviso (aí o teclado segue com a página). */
let itens: RespostaPronta[] = [];
let selecionado = 0;
/** Durante a inserção da resposta: a digitação feita pela própria inserção é ignorada, e Enter não envia. */
let inserindo = false;
let ultimaBusca = 0;
let relogioDoAviso: number | undefined;

/** Liga a lista à página. Chamado uma vez por página, pelo preload dela. */
export function iniciarListaDeRespostas(opcoes: ConfiguracaoBarraRespostas): void {
  configuracao = opcoes;
  aoDocumentoPronto(() => {
    montarLista();
    document.addEventListener('input', aoEscrever, true);
    document.addEventListener('focusout', aoSairDaCaixa, true);
    window.addEventListener('keydown', aoTeclar, true);
    window.addEventListener('resize', reposicionarSeAberta);
  });
}

function aoDocumentoPronto(executar: () => void): void {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', executar, { once: true });
    return;
  }
  executar();
}

/** Monta a lista uma vez, fora do fluxo da página. Fica escondida até haver itens ou aviso. */
function montarLista(): void {
  const { anfitriao: casca, raiz } = criarAnfitriao(configuracao.papel, ESTILO_ANFITRIAO_BARRA, FOLHA_BARRA);
  const area = criarElemento('div', {
    classe: 'lista',
    atributos: { role: 'listbox', 'aria-label': 'Respostas prontas' },
  });
  raiz.appendChild(area);
  document.body.appendChild(casca);
  garantirFolha(raiz);
  anfitriao = casca;
  lista = area;
}

/**
 * Com CSP que bloqueia <style> (o Instagram bloqueia em algumas páginas, como o player mostra), a folha do <style> não
 * entra e a lista sai sem visual. Então a mesma folha entra por construção (adoptedStyleSheets), que a CSP não barra.
 * Onde o <style> entra, nada muda.
 */
function garantirFolha(raiz: ShadowRoot): void {
  try {
    const estilo = raiz.querySelector('style');
    if (estilo === null || estilo.sheet !== null) {
      return;
    }
    const folha = new CSSStyleSheet();
    folha.replaceSync(FOLHA_BARRA);
    raiz.adoptedStyleSheets = [folha];
  } catch {
    // Sem a folha a lista segue funcionando, só sem o visual.
  }
}

/** Digitação na caixa do rodapé. Outros campos da página, como a busca de conversas, ficam de fora. */
function aoEscrever(evento: Event): void {
  const caixa = configuracao.encontrarCaixa();
  if (caixa === null || inserindo || !(evento.target instanceof Node) || !caixa.contains(evento.target)) {
    return;
  }
  const estavaDigitando = digitando;
  digitando = ehDigitacaoDeAtalho(configuracao.lerTexto(caixa));
  selecionado = 0;
  if (!digitando) {
    fecharLista();
    return;
  }
  if (!estavaDigitando) {
    // A lista está abrindo: as respostas guardadas podem estar velhas (criadas ou editadas depois da última vez).
    void buscarRespostas();
  }
  mostrarSugestoes(caixa);
}

/** Pede ao processo principal as respostas de novo. Se duas buscas se cruzarem, vale a mais recente. */
async function buscarRespostas(): Promise<void> {
  const busca = ++ultimaBusca;
  try {
    const recebido = await ipcRenderer.invoke(configuracao.canalListar);
    if (busca !== ultimaBusca) {
      return;
    }
    cache = lerDadosDaLista(recebido);
  } catch {
    // Sem resposta do processo principal: segue com a última lista guardada.
    return;
  }
  const caixa = configuracao.encontrarCaixa();
  if (digitando && caixa !== null) {
    mostrarSugestoes(caixa);
  }
}

/** Lê o que o processo principal respondeu. Formato inesperado vira lista vazia, sem erro. */
function lerDadosDaLista(recebido: unknown): DadosDaLista {
  const campos: Record<string, unknown> =
    typeof recebido === 'object' && recebido !== null ? (recebido as Record<string, unknown>) : {};
  return {
    respostas: Array.isArray(campos.respostas) ? campos.respostas.filter(ehRespostaValida) : [],
    meuNome: typeof campos.meuNome === 'string' ? campos.meuNome : '',
  };
}

/** Só entra na lista resposta com os campos que ela usa. Sem eles, a ordem e a inserção não funcionam. */
function ehRespostaValida(item: unknown): item is RespostaPronta {
  if (typeof item !== 'object' || item === null) {
    return false;
  }
  const campos = item as Record<string, unknown>;
  return (
    typeof campos.id === 'string' &&
    typeof campos.titulo === 'string' &&
    typeof campos.atalho === 'string' &&
    typeof campos.texto === 'string' &&
    typeof campos.usos === 'number'
  );
}

/** Mostra as respostas que casam com o que está na caixa. Sem nenhuma, a lista fecha. */
function mostrarSugestoes(caixa: HTMLElement): void {
  const achadas = respostasDoAtalho(configuracao.lerTexto(caixa), cache.respostas);
  if (achadas.length === 0) {
    fecharLista();
    return;
  }
  itens = achadas;
  selecionado = Math.min(selecionado, achadas.length - 1);
  desenharItens();
  mostrarEm(caixa);
}

/** Desenha os itens e marca o selecionado. Nome e atalho entram como texto, nunca como HTML. */
function desenharItens(): void {
  const destino = lista;
  if (destino === null) {
    return;
  }
  destino.replaceChildren(
    ...itens.map((resposta, indice) => {
      const linha = criarElemento('div', {
        classe: 'item',
        atributos: { role: 'option', 'aria-selected': String(indice === selecionado) },
      });
      linha.appendChild(criarElemento('span', { classe: 'atalho', texto: resposta.atalho }));
      const titulo = resposta.titulo.trim();
      if (titulo !== '') {
        linha.appendChild(document.createTextNode(` — ${titulo}`));
      }
      // O mousedown não tira o foco da caixa: o clique escolhe o item sem a caixa perder a digitação.
      linha.addEventListener('mousedown', (evento) => evento.preventDefault());
      linha.addEventListener('click', (evento) => {
        evento.stopPropagation();
        void escolher(resposta);
      });
      return linha;
    }),
  );
}

/** Põe a lista logo acima da caixa, alinhada à esquerda dela, e mostra. */
function mostrarEm(caixa: HTMLElement): void {
  const casca = anfitriao;
  const area = lista;
  if (casca === null || area === null) {
    return;
  }
  window.clearTimeout(relogioDoAviso);
  const posicao = caixa.getBoundingClientRect();
  const largura = Math.min(LARGURA_LISTA_PX, window.innerWidth - 16);
  area.style.width = `${largura}px`;
  area.style.left = `${Math.max(8, Math.min(posicao.left, window.innerWidth - largura - 8))}px`;
  area.style.bottom = `${Math.max(8, window.innerHeight - posicao.top + 8)}px`;
  casca.style.display = 'block';
}

/** Esconde a lista e cancela o aviso que estiver na tela. */
function fecharLista(): void {
  window.clearTimeout(relogioDoAviso);
  relogioDoAviso = undefined;
  itens = [];
  if (anfitriao !== null) {
    anfitriao.style.display = 'none';
  }
}

/** Mostra uma falha no lugar da lista por alguns segundos. Sem itens, o teclado segue com a página. */
function mostrarAviso(mensagem: string): void {
  const caixa = configuracao.encontrarCaixa();
  if (caixa === null || lista === null) {
    return;
  }
  itens = [];
  lista.replaceChildren(criarElemento('div', { classe: 'aviso', texto: mensagem }));
  mostrarEm(caixa);
  relogioDoAviso = window.setTimeout(fecharLista, TEMPO_AVISO_MS);
}

/** Reposiciona a lista quando a janela muda de tamanho, se ela estiver aberta. */
function reposicionarSeAberta(): void {
  const caixa = configuracao.encontrarCaixa();
  if (caixa !== null && anfitriao?.style.display === 'block') {
    mostrarEm(caixa);
  }
}

/** Saiu da caixa (clique fora, outra conversa): a lista fecha. Clicar num item não tira o foco (ver desenharItens). */
function aoSairDaCaixa(): void {
  fecharLista();
  digitando = false;
}

/**
 * Teclado, na fase de captura (antes da página). Só age com a lista tendo itens ou durante a inserção. Fora disso não
 * consome nada, e a página segue normal.
 */
function aoTeclar(evento: KeyboardEvent): void {
  if (evento.isComposing) {
    return;
  }
  if (!configuracao.valeAgora()) {
    // Fora da página em que a lista vale (outra rota, no Instagram): ela fecha e não captura nada.
    if (itens.length > 0) {
      fecharLista();
    }
    return;
  }
  const acao = acaoDaTecla({
    tecla: evento.key,
    comItens: itens.length > 0,
    inserindo,
    modificadores: evento.shiftKey || evento.ctrlKey || evento.altKey || evento.metaKey,
  });
  switch (acao) {
    case 'segurar-enter':
      consumir(evento);
      return;
    case 'descer':
      consumir(evento);
      selecionado = Math.min(selecionado + 1, itens.length - 1);
      desenharItens();
      return;
    case 'subir':
      consumir(evento);
      selecionado = Math.max(selecionado - 1, 0);
      desenharItens();
      return;
    case 'escolher': {
      consumir(evento);
      const escolhida = itens[selecionado];
      if (escolhida !== undefined) {
        void escolher(escolhida);
      }
      return;
    }
    case 'fechar':
      consumir(evento);
      fecharLista();
      return;
    case 'nada':
      return;
  }
}

/** A tecla é da lista: a página não a recebe, então o Enter não envia e a seta não move o cursor da caixa. */
function consumir(evento: KeyboardEvent): void {
  evento.preventDefault();
  evento.stopPropagation();
}

/** Põe a resposta na caixa no lugar do atalho, com as variáveis trocadas. Fecha a lista. Nunca envia. */
async function escolher(resposta: RespostaPronta): Promise<void> {
  fecharLista();
  digitando = false;
  inserindo = true;
  try {
    const texto = aplicarVariaveis(resposta.texto, {
      nomeContato: configuracao.lerNomeDoContato(),
      meuNome: cache.meuNome,
      agora: new Date(),
    });
    const resultado = await configuracao.substituirTexto(texto);
    if (!resultado.ok) {
      mostrarAviso(resultado.erro);
    }
  } catch {
    mostrarAviso(configuracao.falhaNaCaixa);
  } finally {
    inserindo = false;
  }
}
