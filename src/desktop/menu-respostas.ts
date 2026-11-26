/**
 * Funções puras do menu de respostas prontas (botão Az da caixa e submenu do botão direito) e do diagnóstico do botão
 * Az. Não importam o Electron, então são testáveis sem o app. O menu nativo é montado em menu-contexto.ts e index.ts.
 */

import { nomeDaResposta, ordenarRespostas } from '../core/respostas';
import type { RespostaPronta } from '../core/tipos';

/** Quantas respostas (e quantos modelos) o menu mostra. Mais que isso fica longo demais para escolher com o mouse. */
export const LIMITE_RESPOSTAS_NO_MENU = 30;

/** Tamanho máximo do rótulo de um item. Títulos maiores são cortados com reticências. */
export const LIMITE_ROTULO_NO_MENU = 60;

/** Altura aproximada de um item do menu nativo e folga do menu, em pixels. Servem para abrir o menu acima do botão. */
const ALTURA_ITEM_MENU_PX = 28;
const FOLGA_MENU_PX = 12;

/** Maior coordenada aceita para o botão, em pixels. Acima disso o valor não vem de uma janela real. */
const LIMITE_COORDENADA_PX = 10_000;

/** Tamanho máximo dos textos que a página manda para o diagnóstico (tags, data-testid e motivos). */
const LIMITE_TEXTO_DO_DIAGNOSTICO = 120;

/** Retângulo do botão Az, em pixels da página do WhatsApp. */
export interface RetanguloBotao {
  x: number;
  y: number;
  largura: number;
  altura: number;
}

/** Ponto da janela onde o menu nativo começa. */
export interface PosicaoMenu {
  x: number;
  y: number;
}

/** Como o texto entrou na caixa, para o diagnóstico. "nenhum" quando a caixa nem foi encontrada. */
export type MetodoRegistrado = 'execCommand' | 'colagem' | 'nenhum';

/** O que está sob o centro do botão Az: tag, data-testid e se é o próprio botão. Nunca conteúdo. */
export interface DescricaoDoCentro {
  tag: string;
  testid: string | null;
  eOBotao: boolean;
}

/** Item do menu de respostas prontas: uma resposta, um aviso, o separador ou o link para a tela Respostas. */
export type ItemDoMenuDeRespostas =
  | { tipo: 'resposta'; rotulo: string; indice: number; resposta: RespostaPronta }
  | { tipo: 'aviso'; rotulo: string }
  | { tipo: 'separador' }
  | { tipo: 'gerenciar'; rotulo: string };

/** Pedido do botão Az vindo da página: um clique (com a posição do botão) ou o método de uma inserção. */
export type PedidoDoBotaoAz =
  | { tipo: 'clique'; cliqueNoBotao: boolean; retangulo: RetanguloBotao; centro: DescricaoDoCentro | null }
  | { tipo: 'insercao'; metodo: MetodoRegistrado; motivo: string | null };

/**
 * Uma tentativa do botão Az, para o diagnóstico. Guarda só números, posições, tags e resultados:
 * nunca o texto da mensagem nem o nome do contato.
 */
export interface DiagnosticoBotaoAz {
  cliqueNoBotao: boolean;
  centro: DescricaoDoCentro | null;
  posicao: PosicaoMenu | null;
  quantidadeDeItens: number | null;
  escolhido: { indice: number; tamanho: number } | null;
  metodo: MetodoRegistrado | null;
  presente: boolean | null;
  motivo: string | null;
}

function coordenadaValida(valor: unknown): valor is number {
  return typeof valor === 'number' && Number.isFinite(valor) && valor >= 0 && valor <= LIMITE_COORDENADA_PX;
}

/** Retângulo recebido da página. Null se faltar algum número, se um valor não for finito ou se estiver fora de 0 a 10000. */
export function validarRetanguloDoBotao(dados: unknown): RetanguloBotao | null {
  if (typeof dados !== 'object' || dados === null) {
    return null;
  }
  const { x, y, largura, altura } = dados as Record<string, unknown>;
  if (!coordenadaValida(x) || !coordenadaValida(y) || !coordenadaValida(largura) || !coordenadaValida(altura)) {
    return null;
  }
  return { x, y, largura, altura };
}

/**
 * Ponto onde o menu nativo começa, em pixels da janela: alinhado à borda esquerda do botão e com a base do menu
 * encostada no topo dele. O menu cresce para baixo a partir do ponto, então o y sobe pela altura estimada.
 * origemDaVista é o canto da área da conta dentro da janela.
 */
export function calcularPosicaoMenuRespostas(
  retangulo: RetanguloBotao,
  origemDaVista: { x: number; y: number },
  quantidadeDeItens: number
): PosicaoMenu {
  const alturaEstimada = quantidadeDeItens * ALTURA_ITEM_MENU_PX + FOLGA_MENU_PX;
  return {
    x: Math.round(origemDaVista.x + retangulo.x),
    y: Math.round(origemDaVista.y + retangulo.y - alturaEstimada),
  };
}

/**
 * Prende a posição do menu dentro da janela: o canto de cima e o da esquerda ficam na área da janela, mesmo quando
 * o botão está perto da borda. Um menu longo que sairia pelo topo começa na linha zero, em vez de sumir da tela.
 */
export function prenderPosicaoNaJanela(posicao: PosicaoMenu, janela: { largura: number; altura: number }): PosicaoMenu {
  return {
    x: Math.round(Math.min(Math.max(posicao.x, 0), Math.max(janela.largura, 0))),
    y: Math.round(Math.min(Math.max(posicao.y, 0), Math.max(janela.altura, 0))),
  };
}

/**
 * Ponto do menu de botão direito na janela. O clique vem em pixels da página da conta, que é uma vista dentro da
 * janela (ao lado do trilho e do painel): soma o canto da vista para o menu abrir onde a pessoa clicou.
 */
export function posicaoDoCliqueNaJanela(cantoDaVista: { x: number; y: number }, clique: PosicaoMenu): PosicaoMenu {
  return {
    x: Math.round(cantoDaVista.x + clique.x),
    y: Math.round(cantoDaVista.y + clique.y),
  };
}

/** Texto em uma linha só, cortado no limite com reticências. Espaços e quebras de linha viram um espaço só. */
export function montarRotulo(texto: string, limite: number): string {
  const linha = texto.replace(/\s+/g, ' ').trim();
  const caracteres = Array.from(linha);
  if (caracteres.length <= limite) {
    return linha;
  }
  return `${caracteres.slice(0, limite - 1).join('').trimEnd()}…`;
}

/**
 * Rótulo de uma resposta ou modelo: o título, ou o começo do texto quando o título está vazio.
 * No menu nativo, "&" marca a tecla de atalho e some do rótulo; por isso vai como "&&".
 */
export function rotuloDaResposta(titulo: string, texto: string): string {
  const base = titulo.trim() === '' ? texto : titulo;
  return montarRotulo(base, LIMITE_ROTULO_NO_MENU).replace(/&/g, '&&');
}

/** Itens que entram no menu: os primeiros, até o limite. */
export function limitarItensDoMenu<T>(itens: readonly T[]): T[] {
  return itens.slice(0, LIMITE_RESPOSTAS_NO_MENU);
}

/**
 * Itens do menu de respostas prontas, na ordem de uso e até o limite do menu. Sem respostas, um aviso desabilitado e o
 * link para criar. Com respostas, um separador e o link para gerenciar.
 */
export function montarItensDeRespostas(respostas: readonly RespostaPronta[]): ItemDoMenuDeRespostas[] {
  const emOrdem = limitarItensDoMenu(ordenarRespostas(respostas));
  if (emOrdem.length === 0) {
    return [
      { tipo: 'aviso', rotulo: 'Nenhuma resposta pronta' },
      { tipo: 'gerenciar', rotulo: 'Criar respostas…' },
    ];
  }
  return [
    ...emOrdem.map(
      (resposta, indice): ItemDoMenuDeRespostas => ({
        tipo: 'resposta',
        rotulo: rotuloDaResposta(nomeDaResposta(resposta), resposta.texto),
        indice,
        resposta,
      }),
    ),
    { tipo: 'separador' },
    { tipo: 'gerenciar', rotulo: 'Gerenciar respostas…' },
  ];
}

/**
 * Pedido do botão Az recebido da página. Devolve null se o formato não bater. O centro é só diagnóstico: se vier
 * fora do formato, o clique vale mesmo assim e o centro fica nulo.
 */
export function validarPedidoDoBotaoAz(dados: unknown): PedidoDoBotaoAz | null {
  if (typeof dados !== 'object' || dados === null) {
    return null;
  }
  const registro = dados as Record<string, unknown>;
  if (registro.tipo === 'insercao') {
    const metodo = registro.metodo;
    if (!ehMetodoRegistrado(metodo)) {
      return null;
    }
    return { tipo: 'insercao', metodo, motivo: lerTextoCurto(registro.motivo) };
  }
  if (registro.tipo !== 'clique') {
    return null;
  }
  const retangulo = validarRetanguloDoBotao(dados);
  if (retangulo === null) {
    return null;
  }
  return {
    tipo: 'clique',
    cliqueNoBotao: registro.cliqueNoBotao === true,
    retangulo,
    centro: lerCentro(registro.centro),
  };
}

/**
 * Texto do diagnóstico do botão Az, gravado em diagnostico/botao-az.txt. Uma linha por dado, em português simples.
 * Só traz números, posições, tags e resultados: nunca texto de mensagem nem nome de contato.
 */
export function montarDiagnosticoBotaoAz(diagnostico: DiagnosticoBotaoAz, agora: Date): string {
  const sim = (valor: boolean): string => (valor ? 'sim' : 'não');
  const elemento = (descricao: DescricaoDoCentro): string =>
    `${descricao.tag} (data-testid: ${descricao.testid ?? 'nenhum'})`;
  const centro = diagnostico.centro;
  const posicao = diagnostico.posicao;
  const escolhido = diagnostico.escolhido;
  const linhas = [
    'Diagnóstico do botão Az da caixa de texto',
    `Gravado em: ${formatarDataHora(agora)}`,
    '',
    `Clique recebido no botão: ${sim(diagnostico.cliqueNoBotao)}`,
    centro === null
      ? 'Elemento no centro do botão: não lido'
      : `Elemento no centro do botão: ${elemento(centro)}, é o próprio botão: ${sim(centro.eOBotao)}`,
    posicao === null ? 'Posição enviada ao menu: não enviada' : `Posição enviada ao menu: x ${posicao.x}, y ${posicao.y}`,
    `Itens no menu: ${diagnostico.quantidadeDeItens ?? 'não montado'}`,
    escolhido === null
      ? 'Item escolhido: nenhum'
      : `Item escolhido: posição ${escolhido.indice} (0 = primeiro), ${escolhido.tamanho} caracteres`,
    `Método de inserção: ${diagnostico.metodo ?? 'não tentado'}`,
    `Texto presente após a verificação: ${diagnostico.presente === null ? 'não verificado' : sim(diagnostico.presente)}`,
    `Motivo da falha: ${diagnostico.motivo ?? 'nenhum'}`,
  ];
  return `${linhas.join('\n')}\n`;
}

function ehMetodoRegistrado(valor: unknown): valor is MetodoRegistrado {
  return valor === 'execCommand' || valor === 'colagem' || valor === 'nenhum';
}

function lerTextoCurto(valor: unknown): string | null {
  return typeof valor === 'string' ? valor.slice(0, LIMITE_TEXTO_DO_DIAGNOSTICO) : null;
}

function lerCentro(valor: unknown): DescricaoDoCentro | null {
  if (typeof valor !== 'object' || valor === null) {
    return null;
  }
  const { tag, testid, eOBotao } = valor as Record<string, unknown>;
  if (typeof tag !== 'string' || typeof eOBotao !== 'boolean') {
    return null;
  }
  return {
    tag: tag.slice(0, LIMITE_TEXTO_DO_DIAGNOSTICO),
    testid: typeof testid === 'string' ? testid.slice(0, LIMITE_TEXTO_DO_DIAGNOSTICO) : null,
    eOBotao,
  };
}

/** Data e hora locais, no formato DD/MM/YYYY HH:mm:ss. */
function formatarDataHora(agora: Date): string {
  const dois = (valor: number): string => String(valor).padStart(2, '0');
  const data = `${dois(agora.getDate())}/${dois(agora.getMonth() + 1)}/${agora.getFullYear()}`;
  return `${data} ${dois(agora.getHours())}:${dois(agora.getMinutes())}:${dois(agora.getSeconds())}`;
}
