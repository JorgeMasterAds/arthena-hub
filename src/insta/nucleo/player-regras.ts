/**
 * Regras puras do player turbo (barra sobre os vídeos do Instagram Web). Sem DOM e sem Electron:
 * o código que roda na página usa estas funções, e os testes cobrem tudo aqui.
 */

/** Velocidades que o player oferece, em ordem crescente: 1x, 1,5x e 2x. 1 = normal. */
export const VELOCIDADES = [1, 1.5, 2] as const;

/** Volume de cada toque nas teclas ↑ e ↓. */
export const PASSO_VOLUME = 0.05;

/** Quantos segundos andam as teclas ←, → e os botões de voltar e avançar. */
export const PASSO_TEMPO_SEGUNDOS = 5;

/** Resolução da linha do tempo (valores do input range). */
export const ESCALA_LINHA = 1000;

/** Altura da barra em px: degradê e linha do tempo embaixo, botões logo acima. */
export const ALTURA_BARRA_PX = 84;

/** Altura da linha fina de progresso (vídeo tocando e mouse fora), colada na base do vídeo: 2 a 3 px. */
export const ALTURA_LINHA_FINA_PX = 3;

/** Trecho visível mais estreito que isto não recebe barra (vídeo cortado pela tela ou pelo contêiner). Abaixo de 320 px a barra ainda cabe com o Baixar. */
export const LARGURA_MINIMA_BARRA_PX = 200;

/** Barra mais estreita que isto encolhe o texto do tempo. 2x, tela pequena e Baixar continuam sempre à mostra. */
export const LARGURA_COMPACTA_PX = 320;

/**
 * Recuo da linha de botões à esquerda: o mesmo da linha do tempo, para as duas começarem na mesma linha.
 */
export const RECUO_ESQUERDO_BOTOES_PX = 8;

/**
 * Margem livre à direita da linha de botões. É onde o Instagram põe o botão de mudo do vídeo: a margem deixa o mudo à
 * mostra e clicável. A linha do tempo não tem margem: vai de ponta a ponta.
 */
export const MARGEM_DIREITA_BOTOES_PX = 56;

/**
 * Largura que a linha de botões precisa, sem o recuo e a margem, para caber 2x, tela pequena e Baixar (o tempo encolhe
 * quando falta espaço). Em barra tão estreita que a margem cheia não deixa esse espaço, a margem encolhe (no CSS, com min)
 * para o Baixar não sair da barra.
 */
export const LARGURA_MINIMA_BOTOES_PX = 190;

/** Folga, em px, para uma camada contar como parte do vídeo quando a caixa dela cabe na caixa do vídeo. */
export const FOLGA_CAIXA_DO_VIDEO_PX = 4;

/**
 * Diz se a caixa interna cabe na externa, com a folga. Camada que cabe na caixa do vídeo (botão de play, degradê dos
 * controles do próprio post) faz parte do vídeo e não cobre a barra. Camada maior que o vídeo (fundo de janela, por
 * exemplo) cobre.
 */
export function caixaCabeEm(interna: CaixaTela, externa: CaixaTela, folga: number = FOLGA_CAIXA_DO_VIDEO_PX): boolean {
  return (
    interna.esquerda >= externa.esquerda - folga &&
    interna.topo >= externa.topo - folga &&
    interna.direita <= externa.direita + folga &&
    interna.base <= externa.base + folga
  );
}

/** Mensagem quando o download falha sem motivo legível. */
export const TEXTO_FALHA_BAIXAR = 'Não consegui baixar esta mídia. Tente de novo.';

const TEXTO_BAIXADO = 'Baixado.';
const TAMANHO_MAXIMO_MENSAGEM = 160;

/** Próxima (direção 1) ou anterior (direção -1) velocidade da lista. Nos extremos, fica no extremo. */
export function proximaVelocidade(atual: number, direcao: 1 | -1): number {
  if (!Number.isFinite(atual)) {
    return 1;
  }
  // Compara com folga de 1e-9 para o valor da página (ex.: 1.0000001) não pular a velocidade atual.
  if (direcao === 1) {
    const maior = VELOCIDADES.find((velocidade) => velocidade > atual + 1e-9);
    return maior ?? VELOCIDADES[VELOCIDADES.length - 1];
  }
  const menores = VELOCIDADES.filter((velocidade) => velocidade < atual - 1e-9);
  return menores.length > 0 ? menores[menores.length - 1] : VELOCIDADES[0];
}

/** Velocidade do botão de velocidade: a próxima da lista, e depois de 2x volta para 1x (1x → 1,5x → 2x → 1x). */
export function proximaVelocidadeDoCiclo(atual: number): number {
  const maior = VELOCIDADES.find((velocidade) => velocidade > atual + 1e-9);
  return maior ?? VELOCIDADES[0];
}

/** Volume entre 0 e 1. Valor inválido vira 0 (mudo); acima de 1 fica em 1. */
export function limitarVolume(volume: number): number {
  if (!Number.isFinite(volume)) {
    return 0;
  }
  return Math.min(1, Math.max(0, volume));
}

/**
 * Tempo em m:ss, ou h:mm:ss quando passa de 1 hora. Valor negativo, NaN ou infinito vira "0:00".
 * Ex.: 7 → "0:07", 65 → "1:05", 3723 → "1:02:03".
 */
export function formatarTempo(segundos: number): string {
  if (!Number.isFinite(segundos) || segundos < 0) {
    return '0:00';
  }
  const total = Math.floor(segundos);
  const horas = Math.floor(total / 3600);
  const minutos = Math.floor((total % 3600) / 60);
  const resto = total % 60;
  const ss = String(resto).padStart(2, '0');
  if (horas > 0) {
    return `${horas}:${String(minutos).padStart(2, '0')}:${ss}`;
  }
  return `${minutos}:${ss}`;
}

/** Texto "atual / total" da barra: "0:05 / 1:20". Duração desconhecida aparece como 0:00. */
export function rotuloTempo(atual: number, duracao: number): string {
  return `${formatarTempo(atual)} / ${formatarTempo(duracao)}`;
}

/** Rótulo da velocidade: "1x", "1,5x", "0,75x". Vírgula, como no português do Brasil. */
export function rotuloVelocidade(velocidade: number): string {
  const valor = Number.isFinite(velocidade) && velocidade > 0 ? velocidade : 1;
  const texto = String(Number(valor.toFixed(2))).replace('.', ',');
  return `${texto}x`;
}

/** Rótulo do volume para o aviso na tela: "Volume 40%". */
export function rotuloVolume(volume: number): string {
  return `Volume ${Math.round(limitarVolume(volume) * 100)}%`;
}

/** Ação de teclado que o player reconhece. */
export type AcaoTeclado =
  | { tipo: 'tempo'; segundos: number }
  | { tipo: 'volume'; delta: number }
  | { tipo: 'velocidade'; direcao: 1 | -1 }
  | { tipo: 'mudo' }
  | { tipo: 'playPausa' }
  | { tipo: 'pequena' }
  | { tipo: 'repetir' };

/**
 * Traduz uma tecla (KeyboardEvent.key) para a ação do player. Sem Shift, ←/→ andam 5 s e ↑/↓ mudam o volume.
 * Com Shift, o tempo anda o dobro (10 s). Tecla que não é do player devolve null.
 */
export function acaoDoTeclado(tecla: string, shift: boolean): AcaoTeclado | null {
  const passo = shift ? PASSO_TEMPO_SEGUNDOS * 2 : PASSO_TEMPO_SEGUNDOS;
  switch (tecla) {
    case 'ArrowLeft':
      return { tipo: 'tempo', segundos: -passo };
    case 'ArrowRight':
      return { tipo: 'tempo', segundos: passo };
    case 'ArrowUp':
      return { tipo: 'volume', delta: PASSO_VOLUME };
    case 'ArrowDown':
      return { tipo: 'volume', delta: -PASSO_VOLUME };
    case '[':
      return { tipo: 'velocidade', direcao: -1 };
    case ']':
      return { tipo: 'velocidade', direcao: 1 };
    case 'm':
    case 'M':
      return { tipo: 'mudo' };
    case ' ':
      return { tipo: 'playPausa' };
    case 'p':
    case 'P':
      return { tipo: 'pequena' };
    case 'l':
    case 'L':
      return { tipo: 'repetir' };
    default:
      return null;
  }
}

/** Tempo a que o vídeo deve ir, limitado entre 0 e a duração (quando ela é conhecida). */
export function tempoComPasso(atual: number, passo: number, duracao: number): number {
  const base = Number.isFinite(atual) ? atual : 0;
  const novo = base + passo;
  const limiteSuperior = Number.isFinite(duracao) && duracao > 0 ? duracao : Number.POSITIVE_INFINITY;
  return Math.min(limiteSuperior, Math.max(0, novo));
}

/** Posição da linha do tempo (0 a ESCALA_LINHA) para um tempo do vídeo. Sem duração válida, fica em 0. */
export function valorDaLinha(tempo: number, duracao: number): number {
  if (!Number.isFinite(duracao) || duracao <= 0) return 0;
  const proporcao = Math.min(1, Math.max(0, (Number.isFinite(tempo) ? tempo : 0) / duracao));
  return Math.round(proporcao * ESCALA_LINHA);
}

/** Tempo do vídeo para uma posição da linha (0 a ESCALA_LINHA). Sem duração válida, vai para 0. */
export function tempoDaLinha(valor: number, duracao: number): number {
  if (!Number.isFinite(duracao) || duracao <= 0 || !Number.isFinite(valor)) return 0;
  return Math.min(1, Math.max(0, valor / ESCALA_LINHA)) * duracao;
}

/** Caixa em coordenadas da janela: esquerda, topo, direita e base. */
export interface CaixaTela {
  esquerda: number;
  topo: number;
  direita: number;
  base: number;
}

export interface RecorteTela {
  esquerda: number;
  topo: number;
  largura: number;
  altura: number;
}

/** Parte em comum de duas caixas. Nula quando não há área (inclusive com valor inválido). */
export function interseccao(a: CaixaTela, b: CaixaTela): CaixaTela | null {
  const esquerda = Math.max(a.esquerda, b.esquerda);
  const topo = Math.max(a.topo, b.topo);
  const direita = Math.min(a.direita, b.direita);
  const base = Math.min(a.base, b.base);
  // A comparação com 0 também recusa NaN (valor inválido).
  if (!(direita > esquerda && base > topo)) return null;
  return { esquerda, topo, direita, base };
}

/**
 * Corta o trecho visível do vídeo acima do topo da barra inferior nativa do Instagram (no layout de celular ela fica
 * fixa embaixo da tela e a barra do player não pode cobri-la). Sem barra nativa (topo nulo), o trecho segue como está.
 */
export function limitarAoRodape(visivel: CaixaTela | null, topoRodape: number | null): CaixaTela | null {
  if (visivel === null || topoRodape === null || !Number.isFinite(topoRodape)) return visivel;
  return interseccao(visivel, {
    esquerda: Number.NEGATIVE_INFINITY,
    direita: Number.POSITIVE_INFINITY,
    topo: Number.NEGATIVE_INFINITY,
    base: topoRodape,
  });
}

/**
 * Onde a barra fica: sobre a parte de baixo do trecho visível do vídeo (já recortado pela tela e pelos contêineres).
 * Nula quando sobra espaço menor que a barra: ela some em vez de aparecer cortada.
 */
export function posicaoDaBarra(
  visivel: CaixaTela | null,
  altura: number = ALTURA_BARRA_PX,
  larguraMinima: number = LARGURA_MINIMA_BARRA_PX
): RecorteTela | null {
  if (visivel === null) return null;
  const largura = visivel.direita - visivel.esquerda;
  // A comparação também recusa NaN (valor inválido).
  if (!(largura >= larguraMinima && visivel.base - visivel.topo >= altura)) return null;
  return { esquerda: visivel.esquerda, topo: visivel.base - altura, largura, altura };
}

/** Três pontos na linha do meio da barra (1/4, 1/2 e 3/4 da largura): ali se confere se outra camada cobre o vídeo. */
export function pontosDeAmostraDaBarra(recorte: RecorteTela): Array<{ x: number; y: number }> {
  const y = recorte.topo + recorte.altura / 2;
  return [0.25, 0.5, 0.75].map((fracao) => ({ x: recorte.esquerda + recorte.largura * fracao, y }));
}

/** O vídeo está visível quando pelo menos um ponto de amostra da barra não está coberto por outro elemento da página. */
export function visivelNosPontos(pontosCobertos: ReadonlyArray<boolean>): boolean {
  return pontosCobertos.some((coberto) => !coberto);
}

/**
 * Veredito da barra (true = mostrar, false = esconder), com histerese: a mudança só vale depois de duas leituras seguidas
 * iguais. Uma leitura isolada diferente não muda a barra, porque a cobertura pode oscilar entre duas checagens.
 */
export interface EstadoVeredito {
  /** O que vale agora: true = a barra à mostra. */
  mostrando: boolean;
  /** Leitura diferente do que vale, à espera da confirmação da próxima. Nula quando não há. */
  pendente: boolean | null;
}

/** Veredito depois de uma leitura nova. Sem veredito anterior, a primeira leitura vale direto. */
export function proximoVeredito(anterior: EstadoVeredito | null, leitura: boolean): EstadoVeredito {
  if (anterior === null) return { mostrando: leitura, pendente: null };
  if (leitura === anterior.mostrando) return { mostrando: anterior.mostrando, pendente: null };
  if (anterior.pendente === leitura) return { mostrando: leitura, pendente: null };
  return { mostrando: anterior.mostrando, pendente: leitura };
}

/** Número em CSS: inteiro, decimal ou porcentagem (0,6 e 60% valem). */
const NUMERO_CSS = /^[-+]?(\d+\.?\d*|\.\d+)%?$/;

/**
 * Alfa (0 a 1) de uma cor no texto que o navegador devolve: "transparent", "rgba(0, 0, 0, 0)", "rgb(0 0 0 / 50%)" ou
 * "color(srgb 0 0 0 / 0)". Texto que não dá para ler vale 1 (opaco): o caminho seguro é tratar a camada como coberta.
 */
export function alphaDaCor(cor: string): number {
  const texto = cor.trim().toLowerCase();
  if (texto === 'transparent') return 0;
  const corpo = /^[a-z]+\((.*)\)$/.exec(texto);
  if (corpo === null) return 1;
  // Com barra (rgb(0 0 0 / 0), color(srgb ... / 0)) o alfa vem depois dela. Sem barra, rgba(r, g, b, a) tem quatro números.
  const [canais, depoisDaBarra] = corpo[1].split('/');
  const alfa =
    depoisDaBarra !== undefined
      ? depoisDaBarra.trim()
      : canais
          .trim()
          .split(/[\s,]+/)
          .filter((parte) => NUMERO_CSS.test(parte))[3];
  if (alfa === undefined || !NUMERO_CSS.test(alfa)) return 1;
  const valor = alfa.endsWith('%') ? Number.parseFloat(alfa) / 100 : Number(alfa);
  return Number.isFinite(valor) ? Math.min(1, Math.max(0, valor)) : 1;
}

/** O que um elemento pinta na tela, lido do navegador (ver pinturaDaCamada em pagina/player.ts). */
export interface Pintura {
  /** Opacidade do próprio elemento (0 a 1). */
  opacidade: number;
  /** Alfa da cor de fundo (ver alphaDaCor). */
  alphaDoFundo: number;
  /** Fundo de imagem: nenhum, degradê ou imagem (arquivo). Ver tipoDeFundo. */
  fundo: TipoDeFundo;
  /** Tem borda com largura (o navegador devolve largura zero quando a borda não tem estilo). */
  temBorda: boolean;
  /** Tem texto visível, ou é desenho ou conteúdo substituído (imagem, vídeo, svg, campo de formulário). */
  temConteudo: boolean;
}

/** Caixa, visibilidade e opacidade do elemento pai de um nó de texto, lidas do navegador (ver temTextoVisivelDentro em pagina/player.ts). */
export interface TextoNaTela {
  largura: number;
  altura: number;
  visibilidade: string;
  opacidade: number;
}

/**
 * Diz se o texto aparece na tela: o elemento pai tem caixa maior que 2×2 px, visibilidade diferente de hidden e opacidade
 * acima de zero. Rótulo sr-only (caixa de 1 px, clip, opacidade zero) não aparece, então não torna a camada conteúdo.
 */
export function ehTextoVisivel(texto: TextoNaTela): boolean {
  return texto.largura > 2 && texto.altura > 2 && texto.visibilidade !== 'hidden' && texto.opacidade > 0;
}

/**
 * Diz se o elemento pinta alguma coisa na tela. Sem pintura (opacidade zero, ou fundo transparente sem imagem, borda,
 * texto nem desenho), ele só recebe o clique e não cobre o vídeo que está atrás. Camada escura opaca (fundo de janela)
 * pinta e cobre.
 */
export function pintaAlgo(pintura: Pintura): boolean {
  if (pintura.opacidade === 0) return false;
  return pintura.alphaDoFundo !== 0 || pintura.fundo !== 'nenhum' || pintura.temBorda || pintura.temConteudo;
}

/**
 * Papéis de camada que abre por cima do post (menu, lista de opções, diálogo, dica). Um elemento dentro de uma delas é
 * outra camada, mesmo quando mora perto do vídeo na árvore da página (ex.: o menu "..." do Instagram).
 */
export const PAPEIS_DE_CAMADA_PROPRIA = ['menu', 'menubar', 'listbox', 'dialog', 'alertdialog', 'tooltip'] as const;

/** Seletor CSS dos papéis acima, para o closest() da página. */
export const SELETOR_CAMADA_PROPRIA = PAPEIS_DE_CAMADA_PROPRIA.map((papel) => `[role="${papel}"]`).join(', ');

/** O que a página leu de um elemento no ponto da barra para decidir se ele é do post do vídeo. */
export interface LigacaoComOVideo {
  /** O elemento contém o vídeo ou está dentro dele. */
  ligadoAoVideo: boolean;
  /** O elemento está dentro de uma camada própria (menu, diálogo...) que não contém o vídeo. */
  emCamadaPropriaSemOVideo: boolean;
  /** O elemento está no post ou no diálogo do vídeo, ou num dos contêineres logo acima dele. */
  pertoDoVideo: boolean;
}

/**
 * Diz se o elemento é do próprio post do vídeo (controles, legenda, overlays) e por isso não cobre o vídeo.
 * Um menu ou diálogo à parte nunca é do post, por mais perto que esteja: a barra não pode aparecer por cima dele.
 */
export function ehDoPostPelaLigacao(ligacao: LigacaoComOVideo): boolean {
  if (ligacao.ligadoAoVideo) return true;
  if (ligacao.emCamadaPropriaSemOVideo) return false;
  return ligacao.pertoDoVideo;
}

/**
 * Camada decorativa: não tem texto, imagem, borda nem cor de fundo; no máximo um degradê sobre fundo transparente (é o
 * degradê que o Instagram põe sobre os controles do vídeo).
 */
export function ehCamadaDecorativa(pintura: Pintura): boolean {
  return pintura.alphaDoFundo === 0 && pintura.fundo !== 'imagem' && !pintura.temBorda && !pintura.temConteudo;
}

/**
 * Diz se uma camada que pinta algo cobre a barra do vídeo. Camada decorativa que cabe na caixa do vídeo (com a folga)
 * faz parte do vídeo e não cobre. Qualquer outra cobre, mesmo menor que o vídeo: menu com texto, véu de cor sólida, imagem.
 */
export function camadaCobreOVideo(pintura: Pintura, caixaDaCamada: CaixaTela, caixaDoVideo: CaixaTela): boolean {
  return !(ehCamadaDecorativa(pintura) && caixaCabeEm(caixaDaCamada, caixaDoVideo));
}

/** Espaço que o aviso precisa acima da barra: até 4 linhas de texto, mais a folga de 8 px. */
export const ESPACO_AVISO_PX = 96;

/** O aviso (2x, volume, resultado do Baixar) fica acima da barra quando cabe na janela. Sem espaço, desce para dentro da barra. */
export function avisoCabeAcima(topoDaBarra: number): boolean {
  // A comparação também recusa NaN (valor inválido), que então desce para dentro da barra.
  return topoDaBarra >= ESPACO_AVISO_PX;
}

/**
 * Índice do vídeo principal: o de maior área (zero, negativo ou inválido não conta). Empate: o primeiro da lista, que é a
 * ordem da página. Sem nenhum com área, devolve -1.
 */
export function indiceVideoPrincipal(areas: ReadonlyArray<number>): number {
  let indice = -1;
  let maiorArea = 0;
  areas.forEach((area, posicao) => {
    if (Number.isFinite(area) && area > maiorArea) {
      maiorArea = area;
      indice = posicao;
    }
  });
  return indice;
}

/** Um vídeo na escolha de quem recebe a barra. */
export interface CandidatoBarra {
  /** Área do trecho visível quando o vídeo pode receber a barra. Zero quando não cabe, ou quando outra camada cobre o trecho. */
  area: number;
  /** O ponteiro está sobre o trecho visível do vídeo e nada cobre o ponto. */
  sobPonteiro: boolean;
}

/** Quem recebe a barra, por índice da lista de candidatos (-1 quando ninguém). */
export interface EscolhaDaBarra {
  /** Vídeo sob o ponteiro: o de maior área entre os que estão sob ele. */
  sobPonteiro: number;
  /** Vídeo que recebe a barra à mostra: o sob o ponteiro ou, sem nenhum, o principal (o de maior área). */
  ativo: number;
}

/**
 * Escolhe quem recebe a barra. Vídeo de área zero (sem espaço para a barra, ou coberto por outra camada) nunca é escolhido,
 * nem por estar sob o ponteiro nem como principal.
 */
export function escolherVideoDaBarra(candidatos: ReadonlyArray<CandidatoBarra>): EscolhaDaBarra {
  const sobPonteiro = indiceVideoPrincipal(candidatos.map((candidato) => (candidato.sobPonteiro ? candidato.area : 0)));
  const ativo = sobPonteiro >= 0 ? sobPonteiro : indiceVideoPrincipal(candidatos.map((candidato) => candidato.area));
  return { sobPonteiro, ativo };
}

/** O ponto (x, y) cai dentro da caixa. A borda direita e a base não contam. */
export function ehPontoNaCaixa(x: number, y: number, caixa: CaixaTela): boolean {
  return x >= caixa.esquerda && x < caixa.direita && y >= caixa.topo && y < caixa.base;
}

/** Barra estreita: encolhe o texto do tempo. 2x, tela pequena e Baixar continuam à mostra. */
export function ehModoCompacto(larguraDaBarra: number): boolean {
  return larguraDaBarra < LARGURA_COMPACTA_PX;
}

/** O que pede para a barra inteira (linha do tempo, botões e Baixar) aparecer. */
export interface SituacaoControles {
  /** O mouse está sobre a área visível do vídeo (ou sobre a barra). */
  mouseSobreVideo: boolean;
  /** O vídeo está pausado (inclusive antes de tocar e no fim). */
  pausado: boolean;
  /** A linha do tempo está sendo arrastada. */
  arrastando: boolean;
  /** Foco de teclado dentro da barra. */
  focoNoPlayer: boolean;
}

/** Modo da barra: a completa (linha com bolinha, tempo, 2x, tela pequena e Baixar) ou só a linha fina de progresso. */
export type ModoBarra = 'completa' | 'linhaFina';

/**
 * Barra completa com o mouse sobre o vídeo, com o vídeo pausado, com a linha do tempo sendo arrastada ou com foco de
 * teclado na barra (para não sumir no meio da ação). Vídeo tocando com o mouse fora: só a linha fina de progresso.
 */
export function modoDaBarra(situacao: SituacaoControles): ModoBarra {
  const completa = situacao.mouseSobreVideo || situacao.pausado || situacao.arrastando || situacao.focoNoPlayer;
  return completa ? 'completa' : 'linhaFina';
}

/** O que está acontecendo com o teclado e o mouse, do ponto de vista do player. */
export interface SituacaoTeclado {
  /** KeyboardEvent.key. */
  tecla: string;
  shift: boolean;
  /** O mouse está sobre o vídeo (ou sobre a barra dele). */
  mouseSobreVideo: boolean;
  /** O foco está na barra do player ou no próprio vídeo. */
  focoNoPlayer: boolean;
  /** O foco está em campo de texto, seletor ou botão da página (fora da barra): a tecla é da página. */
  focoAlheio: boolean;
  /** O foco está num botão ou controle nosso (barra ou pílula de Baixar), e não no próprio vídeo. */
  focoNoControle: boolean;
  /**
   * Rota em que o Instagram usa as setas para trocar de vídeo (Reels e stories). Sem Shift, as setas ficam com a
   * página. Opcional: ausente vale false.
   */
  setasDaPagina?: boolean;
}

/**
 * Diz se o player reage à tecla. Regras:
 * - nunca com foco em campo de texto, seletor ou botão da página;
 * - espaço com foco num botão ou controle nosso é do controle, não do vídeo;
 * - só com o mouse sobre o vídeo ou com o foco no player (espaço, setas e demais atalhos);
 * - ← e → só com Shift ou com o mouse sobre o vídeo.
 * Quem chama só chama preventDefault quando a tecla foi tratada.
 */
export function teclaDoPlayerAtiva(situacao: SituacaoTeclado): boolean {
  if (situacao.focoAlheio) return false;
  if (situacao.tecla === ' ' && situacao.focoNoControle) return false;
  if (!situacao.mouseSobreVideo && !situacao.focoNoPlayer) return false;
  const seta = situacao.tecla === 'ArrowLeft' || situacao.tecla === 'ArrowRight';
  if (seta && !situacao.shift && !situacao.mouseSobreVideo) return false;
  const qualquerSeta = seta || situacao.tecla === 'ArrowUp' || situacao.tecla === 'ArrowDown';
  // Reels e stories: ↑/↓/←/→ trocam de vídeo no Instagram. O player só usa as setas com Shift ou com foco na barra.
  if (qualquerSeta && situacao.setasDaPagina === true && !situacao.shift && !situacao.focoNoPlayer) return false;
  return true;
}

/** Rota em que o Instagram troca de vídeo pelas setas do teclado (Reels e stories). */
export function rotaComSetasDaPagina(caminho: string): boolean {
  return /^\/(reels?|stories)\//.test(caminho) || caminho === '/reels' || caminho === '/reels/';
}

/** Depois de um vídeo começar, mudanças de volume por este tempo são da página (o Instagram reaplica o volume dele). */
export const CARENCIA_VOLUME_MS = 1200;
/** Uma mudança de volume conta como do usuário até este tempo depois de um clique ou tecla. */
export const JANELA_INTERACAO_VOLUME_MS = 1000;

/** O que se sabe quando o volume ou o mudo de um vídeo mudou sem ter sido pelo player. */
export interface SituacaoVolume {
  agora: number;
  /** Último clique, toque ou tecla do usuário (Date.now()). */
  ultimaInteracao: number;
  /** Botão do mouse ainda pressionado (arrastando o controle de volume do Instagram, por exemplo). */
  ponteiroPressionado: boolean;
  /** Quando o vídeo começou a carregar ou a tocar pela última vez. */
  iniciouEm: number;
}

/**
 * Decide se uma mudança de volume veio do usuário (vale para todos os vídeos e fica guardada) ou da página
 * (o Instagram reaplicando o volume dele num vídeo novo; o player desfaz e põe o volume escolhido).
 */
export function origemDaMudancaDeVolume(situacao: SituacaoVolume): 'usuario' | 'pagina' {
  if (situacao.agora - situacao.iniciouEm < CARENCIA_VOLUME_MS) return 'pagina';
  const recente = situacao.agora - situacao.ultimaInteracao <= JANELA_INTERACAO_VOLUME_MS;
  return recente || situacao.ponteiroPressionado ? 'usuario' : 'pagina';
}

/** Resultado de um pedido de download, pronto para mostrar na barra. */
export interface ResultadoDownload {
  ok: boolean;
  mensagem: string;
}

/** Resposta do processo principal ao pedido de download. Formato inesperado vira erro com a mensagem padrão. */
export function lerResultadoDoDownload(dados: unknown): ResultadoDownload {
  if (typeof dados !== 'object' || dados === null) {
    return { ok: false, mensagem: TEXTO_FALHA_BAIXAR };
  }
  const registro = dados as Record<string, unknown>;
  const mensagem = typeof registro.mensagem === 'string' ? registro.mensagem.trim() : '';
  if (registro.ok === true) {
    return { ok: true, mensagem: mensagem === '' ? TEXTO_BAIXADO : mensagem.slice(0, TAMANHO_MAXIMO_MENSAGEM) };
  }
  return {
    ok: false,
    mensagem: (mensagem === '' ? TEXTO_FALHA_BAIXAR : mensagem).slice(0, TAMANHO_MAXIMO_MENSAGEM),
  };
}

/** Intervalo mínimo entre dois diagnósticos do player (vídeo tocando sem barra): 30 s. */
export const INTERVALO_DIAGNOSTICO_BARRA_MS = 30000;

/**
 * Diz se pode registrar um diagnóstico agora: nunca houve um (nulo) ou já passou o intervalo. Relógio que voltou para trás
 * (agora antes do último) libera o registro; senão o diagnóstico ficaria mudo até o relógio alcançar o último.
 */
export function podeRegistrarDiagnostico(
  ultimo: number | null,
  agora: number,
  intervalo: number = INTERVALO_DIAGNOSTICO_BARRA_MS
): boolean {
  if (ultimo === null || agora < ultimo) return true;
  return agora - ultimo >= intervalo;
}

/** Tipo de fundo de um elemento, como o diagnóstico descreve: nenhum, degradê ou imagem. */
export type TipoDeFundo = 'nenhum' | 'gradiente' | 'imagem';

/**
 * Tipo de fundo a partir do background-image que o navegador devolve ("none", "linear-gradient(...)", "url(...)").
 * Com url(), é imagem mesmo que um degradê venha junto: a imagem pinta e cobre (ver ehCamadaDecorativa).
 */
export function tipoDeFundo(imagemDeFundo: string): TipoDeFundo {
  const texto = imagemDeFundo.trim().toLowerCase();
  if (texto === '' || texto === 'none') return 'nenhum';
  if (texto.includes('url(')) return 'imagem';
  return texto.includes('gradient(') ? 'gradiente' : 'imagem';
}

/** Palavra curta sem espaço nem símbolo: nome de tag, role, data-testid ou valor de estilo. */
const PALAVRA_SEGURA = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;

/** Valor que pode ir ao diagnóstico. Qualquer outra coisa (texto com espaço, endereço, vazio, ausente) vira "-". */
export function tokenSeguro(valor: string | null | undefined): string {
  return typeof valor === 'string' && PALAVRA_SEGURA.test(valor) ? valor : '-';
}

/** Por que a barra não aparece num vídeo tocando sob o ponteiro. */
export type MotivoBarraAusente =
  // O trecho visível é estreito ou baixo demais para a barra.
  | 'sem-espaco'
  // Os três pontos de amostra estão cobertos por outra camada.
  | 'pontos-cobertos'
  // O ponto do ponteiro está coberto, e outro vídeo ficou com a barra.
  | 'ponteiro-coberto';

/** Elemento que pinta num ponto de amostra. Só nomes e valores de estilo: nada de texto, endereço ou rótulo. */
export interface PontoDiagnostico {
  tag: string;
  role: string;
  testid: string;
  fundo: TipoDeFundo;
  /** Alfa da cor de fundo (0 a 1). */
  alfa: number;
  opacidade: number;
  pointerEvents: string;
  /** Subidas a partir do vídeo até um ancestral que contém o elemento (0 = o próprio vídeo). */
  niveis: number;
  /** Quando esta camada cobre o ponto (ver camadaCobreOVideo): caixa e deslocamento em relação ao vídeo. Nulo se não cobre. */
  cobertura: CoberturaDiagnostico | null;
}

/** Caixa de uma camada que cobre um ponto de amostra, em relação ao vídeo. Só números. */
export interface CoberturaDiagnostico {
  largura: number;
  altura: number;
  /** Canto esquerdo da camada menos o do vídeo, em px (0 = mesma posição). */
  difX: number;
  /** Canto de cima da camada menos o do vídeo, em px. */
  difY: number;
  /** A camada é decorativa (ver ehCamadaDecorativa). Decorativa que não cabe no vídeo também cobre. */
  decorativa: boolean;
}

/** Uma leitura do diagnóstico: a página monta, e o processo principal grava (principal/diagnostico-player.ts). */
export interface DiagnosticoBarra {
  /** Quantos elementos de vídeo a página tem. */
  videos: number;
  /** Posição do vídeo sob o ponteiro entre os vídeos da página (-1 = nenhum). */
  alvo: number;
  /** Posição do vídeo que recebeu a barra (-1 = nenhum). */
  escolhido: number;
  /** Tamanho da janela. */
  janela: { largura: number; altura: number };
  /** Tamanho do trecho visível do vídeo sob o ponteiro. */
  caixa: { largura: number; altura: number };
  motivo: MotivoBarraAusente;
  /** Os três pontos de amostra da linha do meio da barra; nulo quando nenhum elemento pinta ali. */
  pontos: Array<PontoDiagnostico | null>;
}
