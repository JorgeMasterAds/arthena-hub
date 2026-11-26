/**
 * Player turbo sobre os vídeos do Instagram Web: uma barra fixa por vídeo, no corpo da página (fora dos contêineres
 * do Instagram), posta sobre a parte de baixo do trecho do vídeo que está na tela e não é cortado.
 * Só uma barra fica à mostra por vez: a do vídeo sob o mouse ou, sem vídeo sob o mouse, a do vídeo principal (o de
 * maior área visível). As outras ficam ocultas. Vídeo coberto por outra camada (modal, cabeçalho fixo) não recebe barra.
 * A barra completa (linha do tempo, 2x, tela pequena e Baixar) aparece com
 * o mouse sobre o vídeo ou com o vídeo pausado; com o vídeo tocando e o mouse fora, fica só uma linha fina na base dele.
 * Em post, reel ou story sem barra de vídeo, o Baixar vira uma pílula no canto
 * inferior direito.
 *
 * Roda dentro da página (preload em modo sandbox). Regras:
 * - só controla o elemento <video>: não altera nada da página e não envia dados ao Instagram;
 * - a barra só recebe clique nos próprios controles; o resto segue para a página (clicar no vídeo pausa);
 * - volume, mudo e velocidade escolhidos pelo usuário ficam guardados neste computador (localStorage).
 * As regras de cálculo (velocidades, tempo, posição, teclas) estão em nucleo/player-regras.ts.
 */
import {
  alphaDaCor,
  ALTURA_BARRA_PX,
  ALTURA_LINHA_FINA_PX,
  acaoDoTeclado,
  type AcaoTeclado,
  avisoCabeAcima,
  type CaixaTela,
  camadaCobreOVideo,
  type CoberturaDiagnostico,
  ESCALA_LINHA,
  ehCamadaDecorativa,
  ehDoPostPelaLigacao,
  ehModoCompacto,
  ehPontoNaCaixa,
  ehTextoVisivel,
  escolherVideoDaBarra,
  type EstadoVeredito,
  type DiagnosticoBarra,
  interseccao,
  limitarAoRodape,
  limitarVolume,
  MARGEM_DIREITA_BOTOES_PX,
  RECUO_ESQUERDO_BOTOES_PX,
  modoDaBarra,
  type MotivoBarraAusente,
  pintaAlgo,
  type Pintura,
  podeRegistrarDiagnostico,
  type PontoDiagnostico,
  pontosDeAmostraDaBarra,
  posicaoDaBarra,
  proximaVelocidade,
  proximaVelocidadeDoCiclo,
  proximoVeredito,
  type RecorteTela,
  type ResultadoDownload,
  rotuloTempo,
  rotuloVelocidade,
  rotuloVolume,
  tempoComPasso,
  tempoDaLinha,
  teclaDoPlayerAtiva,
  tipoDeFundo,
  tokenSeguro,
  valorDaLinha,
  visivelNosPontos,
  VELOCIDADES,
  origemDaMudancaDeVolume,
  rotaComSetasDaPagina,
  SELETOR_CAMADA_PROPRIA,
} from '../nucleo/player-regras';
import { ehRotuloDeSom, marcarMudancaDoUsuario, mudancaFoiDoUsuario } from './gesto-volume';
import { type BotaoBaixar, criarBotaoBaixar, DURACAO_RESULTADO_ERRO_MS, DURACAO_RESULTADO_MS } from './botao-baixar';

/** Preferências que o processo principal envia ao player. */
export interface ConfigPlayer {
  velocidadePadrao: number;
  somLigadoPadrao: boolean;
  /** Avança sozinho quando um Reel termina. Quem age é o reels-controle.ts: a ponte da página repassa o valor. */
  avancarReelsSozinho: boolean;
}

/** Opções de quem liga o player. */
export interface OpcoesPlayer {
  /** A página bloqueou o <style> do player (CSP). Quem liga aplica o CSS por outro caminho. */
  aoBloquearEstilo?: (css: string) => void;
  /** Pedido do botão Baixar: o processo principal lê a página aberta e responde ok ou erro. */
  aoBaixar?: () => Promise<ResultadoDownload>;
  /** Diagnóstico de vídeo tocando sem barra (ver diagnosticarBarraAusente). Quem liga envia ao processo principal. */
  aoDiagnosticarBarra?: (dados: DiagnosticoBarra) => void;
}

interface PreferenciasSalvas {
  volume?: number;
  mudo?: boolean;
}

type TipoAviso = 'normal' | 'sucesso' | 'erro';

/** Contêiner que corta a imagem do vídeo, com os eixos em que ele corta (overflow diferente de visible). */
interface Corte {
  elemento: Element;
  cortaX: boolean;
  cortaY: boolean;
}

/** Uma checagem de cobertura guardada: quando foi feita e o resultado. Vale por VALIDADE_COBERTURA_MS (ver decidirCobertura). */
interface Checagem<T> {
  quando: number;
  resultado: T;
}

interface Entrada {
  video: HTMLVideoElement;
  /** Barra fixa no corpo da página. */
  raiz: HTMLDivElement;
  aviso: HTMLDivElement;
  /** Linha fina de progresso (vídeo tocando e mouse fora): na base do vídeo, sem bolinha nem texto. */
  linhaFina: HTMLDivElement;
  linha: HTMLInputElement;
  tempo: HTMLSpanElement;
  /** Volume atual ("🔊 40%"), ao lado do Baixar. */
  volume: HTMLSpanElement;
  botaoPlay: HTMLButtonElement;
  botaoVelocidade: HTMLButtonElement;
  botaoPequena: HTMLButtonElement;
  baixar: BotaoBaixar;
  /** Contêineres que cortam o vídeo. Relidos só quando o tamanho do vídeo muda (getComputedStyle é caro). */
  paisQueCortam: Corte[];
  /** Tamanho do vídeo na última leitura dos contêineres. */
  tamanhoVideo: string;
  /** Trecho do vídeo que está na tela e sem corte. Nulo quando nada aparece. */
  caixaVisivel: CaixaTela | null;
  /** Última leitura: true quando o vídeo pôde receber a barra (ela cabe e nenhuma outra camada cobre o trecho). */
  aptaParaBarra: boolean;
  /** Última checagem de cobertura dos pontos da barra (ver coberturaDosPontos). */
  coberturaPontos: Checagem<boolean[]> | null;
  /** Veredito de mostrar ou esconder a barra, com histerese (ver proximoVeredito). Nulo até a primeira checagem. */
  veredito: EstadoVeredito | null;
  /** Última checagem de cobertura do ponteiro sobre o vídeo (ver coberturaDoPonteiro). */
  coberturaPonteiro: Checagem<boolean> | null;
  /** Última posição escrita na barra (evita reescrever o estilo sem mudança). */
  posicaoAplicada: string;
  /** true quando o usuário escolheu uma velocidade neste vídeo: o player deixa de reaplicar a padrão. */
  escolhaDeVelocidade: boolean;
  /** Quando o vídeo começou a carregar ou a tocar pela última vez (ver origemDaMudancaDeVolume). */
  iniciouEm: number;
  arrastando: boolean;
  temporizadorAviso: number | null;
  /** Observa o tamanho do vídeo e do contêiner dele: quando mudam (ao ampliar, por exemplo), a barra é posta de novo. */
  observador: ResizeObserver | null;
  /** Contêiner observado pelo observador (o pai do vídeo). */
  paiObservado: Element | null;
  /** Funções que tiram os ouvintes deste vídeo quando ele sai da página. */
  desligar: Array<() => void>;
}

/** Pílula de Baixar fora da barra: rota de mídia sem barra de vídeo. */
interface Pilula {
  raiz: HTMLDivElement;
  aviso: HTMLDivElement;
  baixar: BotaoBaixar;
  temporizadorAviso: number | null;
}

const ID_ESTILO = 'arthena-insta-estilo-player';
const ATRIBUTO_PAPEL = 'data-arthena-insta';
const PAPEL_PLAYER = 'player';
const PAPEL_PILULA = 'pilula';
const PAPEL_AVISO_GLOBAL = 'aviso-global';
/** Papel do botão da pílula: o seletor do Baixar da barra (data-arthena-insta="baixar") não o pega. */
const PAPEL_BOTAO_PILULA = 'baixar-pilula';
const CHAVE_PREFERENCIAS = 'arthena-insta:player';
const ATRASO_VARREDURA_MS = 150;
const TETO_VARREDURA_MS = 1000;
/** Varredura de garantia: pega vídeo que aparece ou muda de tamanho sem mudança de nós. */
const INTERVALO_VARREDURA_MS = 1000;
/** Com barra à mostra (ou logo após um clique no vídeo), a posição é conferida neste intervalo. Sem isso, para. */
const INTERVALO_ACOMPANHAMENTO_MS = 250;
/** Tempo que uma checagem de cobertura (barra e ponteiro) vale antes de ser refeita (ver decidirCobertura). */
export const VALIDADE_COBERTURA_MS = 250;
/** Depois de um clique ou toque sobre o vídeo, o acompanhamento segue por este tempo (o Instagram pode ampliar o vídeo). */
const JANELA_CLIQUE_MS = 1000;
const DURACAO_AVISO_MS = 900;
/** Vídeos menores que isto (miniaturas de grade) não ganham barra. */
const LARGURA_MINIMA_VIDEO = 200;
const ALTURA_MINIMA_VIDEO = 150;
/** Quantos contêineres acima do vídeo são conferidos ao procurar o que corta a imagem. */
const LIMITE_CONTEINERES = 40;
/** Níveis acima do vídeo em que um elemento ainda é do próprio post (controles, legenda, overlays). Mais alto, já é outra camada. */
const NIVEIS_DO_CONTEINER_DO_VIDEO = 20;
/** Elementos com conteúdo próprio (imagem, vídeo, campo de formulário): pintam mesmo com o fundo transparente. */
const CONTEUDO_SUBSTITUIDO = new Set([
  'IMG',
  'VIDEO',
  'CANVAS',
  'IFRAME',
  'PICTURE',
  'OBJECT',
  'EMBED',
  'INPUT',
  'TEXTAREA',
  'SELECT',
]);
/** Conteúdo próprio dentro de uma camada, em qualquer profundidade (ver temConteudoProprio). Texto é conferido à parte. */
const SELETOR_CONTEUDO_DENTRO = [...CONTEUDO_SUBSTITUIDO].map((tag) => tag.toLowerCase()).join(', ');
/** Quadros seguidos acompanhando uma barra que se mexe (animação ou rolagem). Passou disto, o laço para. */
const LIMITE_QUADROS_EM_MOVIMENTO = 60;

const CAMINHOS_ICONES = {
  /** Ícone de tocar (play). */
  play: '<path d="M8 5v14l11-7z" fill="currentColor"/>',
  /** Ícone de pausar. */
  pausa: '<path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/>',
  /** Ícone de picture-in-picture (tela pequena). */
  pequena:
    '<rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><rect x="12" y="11" width="7" height="5" rx="1" fill="currentColor"/>',
} as const;

/**
 * Estilo injetado uma vez na página. Classes com prefixo ai-; cores escuras translúcidas e realce em degradê.
 * A barra tem altura fixa: a posição é calculada com essa altura.
 */
const ESTILO_PLAYER = `
.ai-player {
  position: fixed;
  z-index: 2147483000;
  box-sizing: border-box;
  height: ${ALTURA_BARRA_PX}px;
  pointer-events: none;
  font: 600 12px/1.2 "Segoe UI", Arial, sans-serif;
  color: #f5f5f5;
  text-align: left;
  transform: translateZ(0);
}

.ai-player[hidden] { display: none; }
.ai-player *, .ai-player *::before, .ai-player *::after { box-sizing: border-box; }
/* Barra inteira (linha do tempo e botões): some e aparece junto, com o degradê. */
.ai-controles {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 4px;
  height: 100%;
  /* Sem margem lateral aqui: a linha do tempo vai de ponta a ponta, e a linha de botões tem a sua (ver .ai-botoes). */
  padding: 26px 0 6px;
  background: linear-gradient(to top, rgba(0, 0, 0, 0.6), rgba(0, 0, 0, 0));
  opacity: 0;
  visibility: hidden;
  transition: opacity 0.2s ease, visibility 0.2s ease;
}

.ai-player.ai-visivel .ai-controles { opacity: 1; visibility: visible; }
/* Só os controles recebem clique. O resto da barra deixa o clique passar para o vídeo. */
.ai-player button, .ai-player input { pointer-events: auto; }

.ai-linha-tempo { display: flex; align-items: center; gap: 8px; height: 18px; min-width: 0; padding: 0 8px; }

.ai-tempo {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.7);
  pointer-events: none;
}

/* Linha de botões (2x, tela pequena, tempo e Baixar): alinhamento estável em qualquer largura */
.ai-botoes {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  min-width: 0;
  padding: 0 ${MARGEM_DIREITA_BOTOES_PX}px 0 ${RECUO_ESQUERDO_BOTOES_PX}px;
  box-sizing: border-box;
}

.ai-player.ai-compacto .ai-botoes {
  padding: 0 10px 0 ${RECUO_ESQUERDO_BOTOES_PX}px;
}

.ai-espaco { flex: 1 1 auto; }

.ai-botao {
  display: inline-grid;
  place-items: center;
  flex: none;
  min-width: 28px;
  min-height: 28px;
  padding: 0 6px;
  border: 0;
  border-radius: 8px;
  background: rgba(20, 20, 22, 0.7);
  color: #f5f5f5;
  font: inherit;
  cursor: pointer;
}

.ai-botao[hidden] { display: none; }
.ai-botao:hover { background: rgba(60, 60, 66, 0.9); }
.ai-botao[aria-pressed="true"] { box-shadow: inset 0 0 0 1px #f09433; }
.ai-botao svg { display: block; width: 16px; height: 16px; }
.ai-texto { min-width: 40px; font-size: 12px; font-weight: 700; }
.ai-player.ai-compacto .ai-tempo { font-size: 11px; }

.ai-volume {
  flex: 0 0 auto;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.7);
  pointer-events: none;
}

.ai-botao:focus-visible,
.ai-linha:focus-visible {
  outline: 2px solid #f09433;
  outline-offset: 2px;
}

.ai-linha {
  -webkit-appearance: none;
  appearance: none;
  height: 18px;
  margin: 0;
  padding: 0;
  background: transparent;
  cursor: pointer;
  --ai-p: 0%;
}

.ai-linha { flex: 1 1 auto; min-width: 0; }
.ai-linha:disabled { cursor: default; opacity: 0.5; }

.ai-linha::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: 4px;
  background: linear-gradient(to right, #f09433, #dc2743, #bc1888) 0 0 / var(--ai-p) 100% no-repeat, rgba(255, 255, 255, 0.3);
}

.ai-linha::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 12px;
  height: 12px;
  margin-top: -4px;
  border: 0;
  border-radius: 50%;
  background: #ffffff;
}

.ai-linha::-moz-range-track {
  height: 4px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.3);
}

.ai-linha::-moz-range-progress {
  height: 4px;
  border-radius: 4px;
  background: linear-gradient(to right, #f09433, #dc2743, #bc1888);
}

.ai-linha::-moz-range-thumb {
  width: 12px;
  height: 12px;
  border: 0;
  border-radius: 50%;
  background: #ffffff;
}

/* Linha fina de progresso: vídeo tocando com o mouse fora. Sem bolinha, tempo nem botão; some quando a barra completa aparece. */
.ai-linha-fina {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: ${ALTURA_LINHA_FINA_PX}px;
  background: linear-gradient(to right, #f09433, #dc2743, #bc1888) 0 0 / var(--ai-p, 0%) 100% no-repeat, rgba(255, 255, 255, 0.3);
  pointer-events: none;
}

.ai-player.ai-visivel .ai-linha-fina { opacity: 0; }

.ai-baixar { display: inline-flex; align-items: center; gap: 6px; padding: 0 10px 0 4px; font-size: 12px; font-weight: 700; }
.ai-baixar:disabled { cursor: progress; }
.ai-baixar[data-estado="sucesso"] { box-shadow: inset 0 0 0 1px rgba(37, 211, 102, 0.7); color: #8fe3b1; }
.ai-baixar[data-estado="erro"] { box-shadow: inset 0 0 0 1px rgba(220, 39, 67, 0.8); color: #f7a7a0; }

.ai-baixar-icone {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: linear-gradient(45deg, #f09433, #dc2743, #bc1888);
  color: #ffffff;
}

.ai-baixar-icone svg { width: 12px; height: 12px; }
.ai-baixar-texto { white-space: nowrap; }

/* Pílula do Baixar fora da barra (rota de mídia sem vídeo com barra): embaixo, no centro. O canto inferior
   direito é do botão de Mensagens do Instagram e dos controles do story. */
.ai-pilula {
  position: fixed;
  left: 50%;
  transform: translateX(-50%);
  bottom: 16px;
  z-index: 2147483000;
  display: flex;
  font: 600 13px/1.2 "Segoe UI", Arial, sans-serif;
  color: #f5f5f5;
}

.ai-pilula[hidden] { display: none; }
.ai-pilula .ai-baixar { min-height: 36px; padding: 4px 16px 4px 4px; border-radius: 999px; font-size: 14px; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.42); }
.ai-pilula .ai-aviso { left: 50%; right: auto; transform: translateX(-50%); width: max-content; max-width: min(280px, calc(100vw - 32px)); }

.ai-baixar-girando {
  display: inline-block;
  width: 12px;
  height: 12px;
  border: 2px solid rgba(255, 255, 255, 0.35);
  border-top-color: #ffffff;
  border-radius: 50%;
  animation: ai-girar 0.8s linear infinite;
}

/* Aviso curto logo acima da barra ("2x", "Volume 40%", resultado do download). Some sozinho. */
.ai-aviso {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 8px);
  transform: translateX(-50%);
  max-width: calc(100% - 16px);
  padding: 6px 12px;
  border-radius: 10px;
  background: rgba(20, 20, 22, 0.86);
  color: #ffffff;
  font: 700 13px/1.3 "Segoe UI", Arial, sans-serif;
  text-align: center;
  white-space: normal;
  opacity: 0;
  transition: opacity 0.15s ease;
  pointer-events: none;
}

.ai-aviso.ai-aviso-visivel { opacity: 1; }

/* Resultado do Baixar quando a barra já saiu da tela (troca de Reel): aviso fixo embaixo, no centro. */
.ai-aviso.ai-aviso-global {
  position: fixed;
  left: 50%;
  right: auto;
  top: auto;
  bottom: 24px;
  transform: translateX(-50%);
  width: max-content;
  max-width: min(420px, calc(100vw - 32px));
  z-index: 2147483646;
}
.ai-aviso.ai-aviso-erro { background: rgba(120, 20, 35, 0.92); }
.ai-aviso.ai-aviso-sucesso { background: rgba(14, 92, 52, 0.92); }
/* Sem espaço acima da barra (vídeo no alto da janela), o aviso desce para dentro dela e continua visível. */
.ai-player.ai-aviso-dentro .ai-aviso { bottom: auto; top: 8px; }

@keyframes ai-girar { to { transform: rotate(360deg); } }

@media (prefers-reduced-motion: reduce) {
  .ai-controles, .ai-aviso { transition: none; }
  .ai-baixar-girando { animation: none; }
}
`;

let configuracao: ConfigPlayer = { velocidadePadrao: 1, somLigadoPadrao: false, avancarReelsSozinho: false };
let preferencias: PreferenciasSalvas = {};
let iniciado = false;
/** Último clique, toque ou tecla do usuário (ver aoInteragir). */
let ultimaInteracao = 0;
/** Botão do mouse pressionado agora (arrastando um controle, por exemplo). */
let ponteiroPressionado = false;
let agendamentoVarredura: number | null = null;
let inicioDaRodada: number | null = null;
let agendamentoQuadro: number | null = null;
/** Vídeo que recebe a barra por estar sob o mouse (o de maior área entre os que estão sob o ponteiro). Nulo: nenhum. */
let videoSobMouse: HTMLVideoElement | null = null;
/** Última posição do ponteiro na janela. Nula quando o ponteiro saiu dela. O quadro é quem decide a barra. */
let ultimoPonteiro: { x: number; y: number } | null = null;
let aoBaixarPedido: (() => Promise<ResultadoDownload>) | null = null;
/** Destino do diagnóstico de vídeo tocando sem barra (ver diagnosticarBarraAusente). Nulo: quem liga não pediu. */
let aoDiagnosticarBarra: ((dados: DiagnosticoBarra) => void) | null = null;
/** Último diagnóstico enviado (Date.now). Nulo: nenhum ainda. Um a cada 30 s (ver podeRegistrarDiagnostico). */
let ultimoDiagnosticoBarra: number | null = null;
let pilulaDeBaixar: Pilula | null = null;
/** Rota da última passada do quadro: troca de rota põe a pílula e o Baixar da barra em dia. */
let rotaVista: string | null = null;
let quadrosEmMovimento = 0;
/** Até quando o acompanhamento de 250 ms vale por causa de um clique no vídeo (Date.now). */
let acompanharAte = 0;
/** Intervalo do acompanhamento leve. Nulo quando parado. */
let intervaloAcompanhar: number | null = null;
/** Revisão agendada de uma checagem reaproveitada: quando vence, um quadro confere de novo. Nula quando não há. */
let revisaoCobertura: { id: number; ate: number } | null = null;
/** Uma entrada por vídeo. WeakMap: o vídeo que a página remove não fica preso na memória. */
const porVideo = new WeakMap<HTMLVideoElement, Entrada>();
/** Entradas com vídeo ainda na página. Cada uma sai daqui quando o vídeo some. */
const vivas = new Set<Entrada>();
/** Quem liga o player diz como aplicar o CSS quando a página bloqueia o <style> (ver instalarEstilo). */
let aoBloquearEstilo: ((css: string) => void) | null = null;
let estiloPedidoAoPrincipal = false;

/** Ícone SVG fixo (conteúdo constante, nenhum dado da página). */
function svgIcone(caminho: string): string {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${caminho}</svg>`;
}

/** Vídeo grande o bastante para ganhar barra. Miniaturas de grade ficam de fora. */
function ehVideoVisivel(video: HTMLVideoElement): boolean {
  if (!video.isConnected) {
    return false;
  }
  const caixa = video.getBoundingClientRect();
  return caixa.width >= LARGURA_MINIMA_VIDEO && caixa.height >= ALTURA_MINIMA_VIDEO;
}

/** Configuração vinda do processo principal, com valores seguros quando algo vier errado. */
function validarConfig(config: ConfigPlayer): ConfigPlayer {
  // Velocidade fora da lista (preferência antiga, por exemplo) cai em 1x, como um valor inválido.
  const velocidade = VELOCIDADES.find((valor) => Math.abs(valor - config.velocidadePadrao) < 1e-9) ?? 1;
  return {
    velocidadePadrao: velocidade,
    somLigadoPadrao: config.somLigadoPadrao === true,
    avancarReelsSozinho: config.avancarReelsSozinho === true
  };
}

/** Volume e mudo que o usuário escolheu antes. Dado inválido ou armazenamento indisponível: nada salvo. */
function lerPreferencias(): PreferenciasSalvas {
  try {
    const bruto = window.localStorage.getItem(CHAVE_PREFERENCIAS);
    if (bruto === null) {
      return {};
    }
    const dados: unknown = JSON.parse(bruto);
    if (typeof dados !== 'object' || dados === null) {
      return {};
    }
    const registro = dados as Record<string, unknown>;
    const saida: PreferenciasSalvas = {};
    if (typeof registro.volume === 'number' && Number.isFinite(registro.volume)) {
      saida.volume = limitarVolume(registro.volume);
    }
    if (typeof registro.mudo === 'boolean') {
      saida.mudo = registro.mudo;
    }
    return saida;
  } catch {
    return {};
  }
}

function salvarPreferencias(): void {
  try {
    window.localStorage.setItem(CHAVE_PREFERENCIAS, JSON.stringify(preferencias));
  } catch {
    // Armazenamento indisponível: o volume vale só até a página ser recarregada.
  }
}

/** Mudança feita pela própria barra (não conta como mudança da página). */
function dentroDeElementoNosso(no: Node): boolean {
  const base = no instanceof Element ? no : no.parentElement;
  return base !== null && base.closest(`[${ATRIBUTO_PAPEL}]`) !== null;
}

/**
 * Debounce com teto: a varredura roda 150 ms depois da última mudança, e no máximo 1 s depois da primeira
 * mudança da rodada, mesmo com o Instagram mudando a página sem parar.
 */
function agendarVarredura(): void {
  const agora = Date.now();
  if (inicioDaRodada === null) {
    inicioDaRodada = agora;
  }
  if (agendamentoVarredura !== null) {
    window.clearTimeout(agendamentoVarredura);
  }
  const restante = Math.max(0, TETO_VARREDURA_MS - (agora - inicioDaRodada));
  agendamentoVarredura = window.setTimeout(() => {
    agendamentoVarredura = null;
    inicioDaRodada = null;
    varrer();
  }, Math.min(ATRASO_VARREDURA_MS, restante));
}

/** Área da janela de visualização, sem barras de rolagem (a barra fixa usa as mesmas coordenadas). */
function janelaDeVisualizacao(): CaixaTela {
  const raiz = document.documentElement;
  const largura = raiz.clientWidth > 0 ? raiz.clientWidth : window.innerWidth;
  const altura = raiz.clientHeight > 0 ? raiz.clientHeight : window.innerHeight;
  return { esquerda: 0, topo: 0, direita: largura, base: altura };
}

/**
 * Contêineres acima do vídeo que cortam o que passa da borda deles (overflow diferente de visible). Cada eixo
 * vale por si: um contêiner que só corta na horizontal não corta o vídeo na vertical.
 */
function paisQueCortam(video: HTMLVideoElement): Corte[] {
  const saida: Corte[] = [];
  let atual = video.parentElement;
  while (
    atual !== null &&
    atual !== document.body &&
    atual !== document.documentElement &&
    saida.length < LIMITE_CONTEINERES
  ) {
    const estilo = window.getComputedStyle(atual);
    const cortaX = estilo.overflowX !== 'visible';
    const cortaY = estilo.overflowY !== 'visible';
    if (cortaX || cortaY) {
      saida.push({ elemento: atual, cortaX, cortaY });
    }
    atual = atual.parentElement;
  }
  return saida;
}

/** Trecho do vídeo que está na tela e não é cortado pelos contêineres dele. Nulo quando nada aparece. */
function caixaVisivelDoVideo(entrada: Entrada): CaixaTela | null {
  const { video } = entrada;
  if (!video.isConnected) {
    return null;
  }
  const alvo = video.getBoundingClientRect();
  const tamanho = `${Math.round(alvo.width)}x${Math.round(alvo.height)}`;
  const paiMudou = video.parentElement !== entrada.paiObservado;
  const cortesInvalidos = entrada.paisQueCortam.length === 0 || entrada.paisQueCortam.some((c) => !c.elemento.isConnected);
  if (tamanho !== entrada.tamanhoVideo || paiMudou || cortesInvalidos) {
    entrada.tamanhoVideo = tamanho;
    entrada.paisQueCortam = paisQueCortam(video);
    if (paiMudou) {
      atualizarObservacaoDoPai(entrada);
    }
    entrada.coberturaPontos = null;
    entrada.coberturaPonteiro = null;
  }
  let caixa = interseccao(
    { esquerda: alvo.left, topo: alvo.top, direita: alvo.right, base: alvo.bottom },
    janelaDeVisualizacao()
  );
  for (const corte of entrada.paisQueCortam) {
    if (caixa === null) {
      break;
    }
    const area = corte.elemento.getBoundingClientRect();
    // Eixo sem corte fica aberto (infinito): só o eixo que corta limita o trecho visível.
    caixa = interseccao(caixa, {
      esquerda: corte.cortaX ? area.left : Number.NEGATIVE_INFINITY,
      direita: corte.cortaX ? area.right : Number.POSITIVE_INFINITY,
      topo: corte.cortaY ? area.top : Number.NEGATIVE_INFINITY,
      base: corte.cortaY ? area.bottom : Number.POSITIVE_INFINITY,
    });
  }
  return limitarAoRodape(caixa, topoDoRodapeNativo());
}

/**
 * Topo da barra inferior nativa do Instagram, quando a página está no layout de celular (identificador de iPhone do
 * modo celular): ela fica fixa embaixo da tela. Nulo no desktop, onde não há essa barra.
 */
function topoDoRodapeNativo(): number | null {
  if (!/iPhone/.test(navigator.userAgent)) return null;
  for (
    let atual: Element | null = document.querySelector('a[href="/explore/"]');
    atual !== null && atual !== document.body;
    atual = atual.parentElement
  ) {
    if (window.getComputedStyle(atual).position !== 'fixed') continue;
    const caixa = atual.getBoundingClientRect();
    if (caixa.height > 0 && caixa.height <= 120 && caixa.bottom >= window.innerHeight - 2) {
      return caixa.top;
    }
  }
  return null;
}

/** Tamanho do vídeo na tela. Só retângulo: estilo calculado é caro e fica para quando o tamanho muda. */
function tamanhoDoVideo(video: HTMLVideoElement): string {
  const caixa = video.getBoundingClientRect();
  return `${caixa.width}x${caixa.height}`;
}

/** Duas caixas iguais (ou ambas nulas). Diz se a barra precisa de quadro. */
function mesmaCaixa(a: CaixaTela | null, b: CaixaTela | null): boolean {
  if (a === null || b === null) return a === b;
  return a.esquerda === b.esquerda && a.topo === b.topo && a.direita === b.direita && a.base === b.base;
}

/**
 * Diz se algum texto dentro da camada aparece na tela. Confere cada nó de texto não vazio pelo elemento pai (caixa, visibilidade
 * e opacidade, ver ehTextoVisivel): rótulo sr-only não conta. Para no primeiro texto visível.
 */
function temTextoVisivelDentro(no: Element): boolean {
  const caminhador = document.createTreeWalker(no, NodeFilter.SHOW_TEXT);
  for (let noDeTexto = caminhador.nextNode(); noDeTexto !== null; noDeTexto = caminhador.nextNode()) {
    const pai = noDeTexto.parentElement;
    if (pai === null || (noDeTexto.textContent ?? '').trim() === '') continue;
    const caixa = pai.getBoundingClientRect();
    const estilo = window.getComputedStyle(pai);
    if (
      ehTextoVisivel({
        largura: caixa.width,
        altura: caixa.height,
        visibilidade: estilo.visibility,
        opacidade: Number.parseFloat(estilo.opacity),
      })
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Diz se a camada tem conteúdo próprio, que pinta mesmo sem fundo: desenho (svg), imagem, vídeo ou campo de formulário no
 * próprio elemento, ou, em qualquer profundidade dentro dele, texto visível ou um desses elementos. Ícone SVG dentro de um
 * contêiner sem texto não conta: a camada segue decorativa. Texto de rótulo escondido (sr-only) também não conta.
 */
function temConteudoProprio(no: Element): boolean {
  if (no instanceof SVGElement || CONTEUDO_SUBSTITUIDO.has(no.tagName)) return true;
  if (no.querySelector(SELETOR_CONTEUDO_DENTRO) !== null) return true;
  return temTextoVisivelDentro(no);
}

/** Pintura de um elemento da página, lida do navegador (ver pintaAlgo em nucleo/player-regras.ts). */
function pinturaDaCamada(no: Element): Pintura {
  const estilo = window.getComputedStyle(no);
  return {
    opacidade: Number.parseFloat(estilo.opacity),
    alphaDoFundo: alphaDaCor(estilo.backgroundColor),
    fundo: tipoDeFundo(estilo.backgroundImage),
    temBorda: [estilo.borderTopWidth, estilo.borderRightWidth, estilo.borderBottomWidth, estilo.borderLeftWidth].some(
      (largura) => Number.parseFloat(largura) > 0,
    ),
    temConteudo: temConteudoProprio(no),
  };
}

/**
 * Primeiro elemento da página, de cima para baixo, que pinta algo no ponto. A barra do player fica de fora, e a camada
 * que não pinta nada (transparente, com opacidade zero) também: ela só recebe o clique e não cobre o vídeo.
 */
function camadaQuePintaNoPonto(x: number, y: number): Element | null {
  for (const no of document.elementsFromPoint(x, y)) {
    if (!dentroDeElementoNosso(no) && pintaAlgo(pinturaDaCamada(no))) return no;
  }
  return null;
}

/** Caixa de um elemento na janela (as mesmas coordenadas da barra). */
function caixaDoElemento(no: Element): CaixaTela {
  const caixa = no.getBoundingClientRect();
  return { esquerda: caixa.left, topo: caixa.top, direita: caixa.right, base: caixa.bottom };
}

/**
 * O elemento contém o vídeo, ou está dentro dele ou de um dos níveis acima dele: controles e legenda do próprio post.
 * Menu, lista ou diálogo à parte (que não contém o vídeo) é outra camada, mesmo dentro desses níveis (ehDoPostPelaLigacao).
 */
function ehDoPostDoVideo(video: HTMLVideoElement, no: Element): boolean {
  const camadaPropria = no.closest(SELETOR_CAMADA_PROPRIA);
  return ehDoPostPelaLigacao({
    ligadoAoVideo: no.contains(video) || video.contains(no),
    emCamadaPropriaSemOVideo: camadaPropria !== null && !camadaPropria.contains(video),
    pertoDoVideo: estaPertoDoVideo(video, no),
  });
}

/** O elemento está no post ou no diálogo do vídeo, ou num dos contêineres logo acima dele (até o main). */
function estaPertoDoVideo(video: HTMLVideoElement, no: Element): boolean {
  const postOuDialogo = video.closest('article, [role="dialog"]');
  if (postOuDialogo !== null && postOuDialogo.contains(no)) return true;
  let atual: Element | null = video;
  for (
    let nivel = 0;
    atual !== null && atual !== document.body && atual !== document.documentElement && atual.tagName !== 'MAIN' && nivel <= NIVEIS_DO_CONTEINER_DO_VIDEO;
    nivel++
  ) {
    if (atual.contains(no)) return true;
    atual = atual.parentElement;
  }
  return false;
}

/**
 * Camada que cobre o ponto do vídeo, ou nula quando o vídeo está à vista ali (modal por cima do feed, cabeçalho fixo,
 * painel). Olha os elementos que pintam, de cima para baixo, sem a barra. O primeiro que é do post (o vídeo, um ancestral
 * ou algo dentro dos níveis acima dele) mostra que o vídeo está à vista. Camada decorativa que cabe na caixa do vídeo não
 * conta (camadaCobreOVideo), e a olhada segue para baixo: um menu com texto por baixo de um degradê continua coberto.
 */
function camadaQueCobreNoPonto(video: HTMLVideoElement, x: number, y: number): Element | null {
  const caixaDoVideo = caixaDoElemento(video);
  for (const no of document.elementsFromPoint(x, y)) {
    if (dentroDeElementoNosso(no)) continue;
    const pintura = pinturaDaCamada(no);
    if (!pintaAlgo(pintura)) continue;
    if (ehDoPostDoVideo(video, no)) return null;
    if (camadaCobreOVideo(pintura, caixaDoElemento(no), caixaDoVideo)) return no;
  }
  return null;
}

/** Diz se outra camada cobre o ponto do vídeo (ver camadaQueCobreNoPonto). */
function pontoCobertoPorOutraCamada(video: HTMLVideoElement, x: number, y: number): boolean {
  return camadaQueCobreNoPonto(video, x, y) !== null;
}

/** O que fazer com a checagem guardada (ver coberturaDosPontos): conferir de novo, ou reaproveitar e pedir revisão. */
export type DecisaoDeCobertura = 'conferir' | 'reaproveitar';

/**
 * Decide se a checagem guardada serve. Sem checagem, ou pedida à força, confere. Dentro de VALIDADE_COBERTURA_MS,
 * reaproveita (e pede revisão para quando vencer). Vencida, confere de novo, mesmo com a caixa e o ponteiro parados: uma
 * camada pode sair da frente do vídeo sem mudar a caixa (opacidade, display, transform de um vizinho), e isso não muda
 * a árvore do DOM, então a varredura de mudança de nós não roda. Quem confere de novo é a revisão agendada e a varredura
 * de garantia, a cada 1 s, que refaz a checagem à força (ver varrer).
 */
export function decidirCobertura(anterior: { quando: number } | null, agora: number, forcar: boolean): DecisaoDeCobertura {
  if (forcar || anterior === null) return 'conferir';
  return agora - anterior.quando < VALIDADE_COBERTURA_MS ? 'reaproveitar' : 'conferir';
}

/** Pede um quadro quando a checagem reaproveitada vencer: sem isso, uma barra parada não voltaria a conferir. */
function agendarRevisaoCobertura(quando: number): void {
  const ate = quando + VALIDADE_COBERTURA_MS;
  if (revisaoCobertura !== null && revisaoCobertura.ate <= ate) return;
  if (revisaoCobertura !== null) window.clearTimeout(revisaoCobertura.id);
  const id = window.setTimeout(
    () => {
      revisaoCobertura = null;
      agendarQuadro();
    },
    Math.max(0, ate - Date.now())
  );
  revisaoCobertura = { id, ate };
}

/**
 * Cobertura dos pontos de amostra da barra, por vídeo (true = outra camada cobre). A checagem (os três pontos) vale
 * VALIDADE_COBERTURA_MS (ver decidirCobertura). Forçada (varredura do DOM), refaz: a página pode ter trazido uma camada
 * nova. O critério de quem fica por cima não muda (pontoCobertoPorOutraCamada). Cada checagem nova é uma leitura do
 * veredito da barra (ver proximoVeredito); a reaproveitada não conta de novo.
 */
function coberturaDosPontos(entrada: Entrada, recorte: RecorteTela, forcar: boolean): void {
  const agora = Date.now();
  const anterior = entrada.coberturaPontos;
  if (anterior !== null && decidirCobertura(anterior, agora, forcar) === 'reaproveitar') {
    agendarRevisaoCobertura(anterior.quando);
    return;
  }
  const resultado = pontosDeAmostraDaBarra(recorte).map((ponto) =>
    pontoCobertoPorOutraCamada(entrada.video, ponto.x, ponto.y)
  );
  entrada.coberturaPontos = { quando: agora, resultado };
  entrada.veredito = proximoVeredito(entrada.veredito, visivelNosPontos(resultado));
  // Leitura que ainda não confirmou o veredito: a próxima checagem (depois da validade) é pedida, sem esperar outro evento.
  if (entrada.veredito.pendente !== null) agendarRevisaoCobertura(agora);
}

/**
 * Se o ponto do ponteiro, sobre o vídeo, está coberto por outra camada. Mesmo critério de coberturaDosPontos, com a
 * mesma validade (o ponteiro e a camada sob ele mudam sem aviso).
 */
function coberturaDoPonteiro(entrada: Entrada, ponteiro: { x: number; y: number }): boolean {
  const agora = Date.now();
  const anterior = entrada.coberturaPonteiro;
  if (anterior !== null && decidirCobertura(anterior, agora, false) === 'reaproveitar') {
    agendarRevisaoCobertura(anterior.quando);
    return anterior.resultado;
  }
  const resultado = pontoCobertoPorOutraCamada(entrada.video, ponteiro.x, ponteiro.y);
  entrada.coberturaPonteiro = { quando: agora, resultado };
  return resultado;
}

/**
 * Recorte onde a barra fica sobre o vídeo, ou nulo quando ela não cabe ou quando outra camada cobre o trecho onde ela
 * ficaria (a barra não aparece por cima de modal ou de cabeçalho). forcar refaz a checagem de cobertura. Mostrar ou
 * esconder depende de duas leituras seguidas (ver proximoVeredito).
 */
function recorteDaBarra(entrada: Entrada, caixa: CaixaTela | null, forcar = false): RecorteTela | null {
  const recorte = posicaoDaBarra(caixa);
  if (recorte === null || caixa === null) return null;
  coberturaDosPontos(entrada, recorte, forcar);
  return entrada.veredito?.mostrando === true ? recorte : null;
}

/** Põe a barra sobre o trecho visível, ou esconde quando não cabe. Escreve só o que mudou. */
function aplicarPosicao(entrada: Entrada, recorte: RecorteTela | null): void {
  const { raiz } = entrada;
  if (recorte === null) {
    if (!raiz.hidden) raiz.hidden = true;
    return;
  }
  if (raiz.hidden) raiz.hidden = false;
  const esq = Math.round(recorte.esquerda);
  const top = Math.round(recorte.topo);
  const larg = Math.round(recorte.largura);
  const alt = Math.round(recorte.altura);
  const chave = `${esq}|${top}|${larg}|${alt}`;
  if (chave === entrada.posicaoAplicada) return;
  entrada.posicaoAplicada = chave;
  raiz.style.left = `${esq}px`;
  raiz.style.top = `${top}px`;
  raiz.style.width = `${larg}px`;
  raiz.style.height = `${alt}px`;
  raiz.classList.toggle('ai-compacto', ehModoCompacto(larg));
  raiz.classList.toggle('ai-aviso-dentro', !avisoCabeAcima(top));
}

/** Área de uma caixa (zero quando ela é nula). */
function areaDaCaixa(caixa: CaixaTela | null): number {
  return caixa === null ? 0 : (caixa.direita - caixa.esquerda) * (caixa.base - caixa.topo);
}

/** Ordem da página: o vídeo que vem antes no documento fica primeiro (desempate do vídeo principal). */
function ordemDaPagina(a: Entrada, b: Entrada): number {
  if (a.video === b.video) return 0;
  return a.video.compareDocumentPosition(b.video) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

/**
 * Um quadro: mede todos os vídeos primeiro e só depois escreve as posições (um lote por quadro, sem recalcular o layout
 * a cada barra). Escolhe a única barra à mostra: a do vídeo sob o mouse ou, sem vídeo sob o mouse, a do vídeo principal
 * (maior área visível). As outras ficam ocultas, não removidas. Também põe a pílula de Baixar no lugar. Se alguma caixa
 * ainda estiver mudando (animação ou rolagem), pede mais um quadro, por tempo limitado. Parado, nenhum quadro é pedido.
 */
function quadro(): void {
  agendamentoQuadro = null;
  let mexeu = false;
  try {
    const medidas = Array.from(vivas)
      .sort(ordemDaPagina)
      .map((entrada) => {
        const caixa = caixaVisivelDoVideo(entrada);
        if (!mesmaCaixa(caixa, entrada.caixaVisivel)) mexeu = true;
        entrada.caixaVisivel = caixa;
        // Vídeo coberto por outra camada não recebe a barra: ela ficaria por cima dessa camada.
        const recorte = recorteDaBarra(entrada, caixa);
        entrada.aptaParaBarra = recorte !== null;
        const sobPonteiro =
          ultimoPonteiro !== null &&
          caixa !== null &&
          ehPontoNaCaixa(ultimoPonteiro.x, ultimoPonteiro.y, caixa) &&
          !coberturaDoPonteiro(entrada, ultimoPonteiro);
        return { entrada, recorte, sobPonteiro, area: recorte !== null ? areaDaCaixa(caixa) : 0 };
      });
    // Quem recebe a barra: o vídeo sob o ponteiro (sem cobertura) ou, sem nenhum, o principal.
    // Vídeo que não cabe a barra ou que está coberto não conta.
    const escolha = escolherVideoDaBarra(medidas.map(({ area, sobPonteiro }) => ({ area, sobPonteiro })));
    videoSobMouse = escolha.sobPonteiro >= 0 ? medidas[escolha.sobPonteiro].entrada.video : null;
    medidas.forEach(({ entrada, recorte }, posicao) => {
      aplicarPosicao(entrada, posicao === escolha.ativo ? recorte : null);
      atualizarVisibilidadeControles(entrada);
      entrada.baixar.atualizarRota(location.pathname);
    });
    atualizarPilula(garantirPilula());
    rotaVista = location.pathname;
    const entradas = medidas.map(({ entrada }) => entrada);
    diagnosticarBarraAusente(entradas, escolha.ativo >= 0 ? entradas[escolha.ativo] : null);
  } catch {
    // A página mudou no meio do quadro. A próxima passada tenta de novo.
  }
  quadrosEmMovimento = mexeu ? quadrosEmMovimento + 1 : 0;
  if (mexeu && quadrosEmMovimento <= LIMITE_QUADROS_EM_MOVIMENTO) agendarQuadro();
  ajustarAcompanhamento();
}

/**
 * Pede um quadro. Rolagem, redimensionamento, play, pausa, tempo, movimento do ponteiro e mudanças da página chamam
 * isto; só uma rodada fica pendente. Sem nada pedindo, nenhum quadro roda.
 */
function agendarQuadro(): void {
  if (agendamentoQuadro !== null) return;
  agendamentoQuadro = window.requestAnimationFrame(quadro);
}

/**
 * Diagnóstico de vídeo tocando sem barra (Reels em tela cheia, por exemplo). Quando o ponteiro está sobre um vídeo tocando
 * e nenhuma barra aparece nele, envia uma leitura: no máximo uma a cada 30 s. Lê só estilo, nome de tag e os atributos
 * role e data-testid (ver descreverCamada). Não muda nada na página.
 */
function diagnosticarBarraAusente(entradas: Entrada[], ativa: Entrada | null): void {
  const ponteiro = ultimoPonteiro;
  const destino = aoDiagnosticarBarra;
  if (ponteiro === null || destino === null) return;
  const sob = entradas.filter(
    (entrada) =>
      entrada.caixaVisivel !== null &&
      ehPontoNaCaixa(ponteiro.x, ponteiro.y, entrada.caixaVisivel) &&
      !entrada.video.paused &&
      !entrada.video.ended
  );
  // Só interessa vídeo tocando sob o ponteiro sem barra à mostra. Com barra em algum deles, não há o que registrar.
  if (sob.length === 0 || sob.some((entrada) => !entrada.raiz.hidden)) return;
  const agora = Date.now();
  if (!podeRegistrarDiagnostico(ultimoDiagnosticoBarra, agora)) return;
  ultimoDiagnosticoBarra = agora;
  try {
    const alvo = sob.reduce((maior, atual) =>
      areaDaCaixa(atual.caixaVisivel) > areaDaCaixa(maior.caixaVisivel) ? atual : maior
    );
    if (alvo.caixaVisivel === null) return;
    destino(montarDiagnosticoDaBarra(alvo, alvo.caixaVisivel, ativa));
  } catch {
    // A página mudou no meio da leitura. A próxima tenta de novo, depois do intervalo.
  }
}

/** Leitura do diagnóstico para o vídeo sob o ponteiro: o motivo, o trecho visível e o que pinta nos três pontos. */
function montarDiagnosticoDaBarra(alvo: Entrada, caixa: CaixaTela, ativa: Entrada | null): DiagnosticoBarra {
  const videos = Array.from(document.querySelectorAll('video'));
  const motivo: MotivoBarraAusente =
    posicaoDaBarra(caixa) === null ? 'sem-espaco' : alvo.aptaParaBarra ? 'ponteiro-coberto' : 'pontos-cobertos';
  // Os mesmos pontos que a barra usaria, mesmo quando ela não cabe (o recorte é montado sem o critério de tamanho).
  const recorte: RecorteTela = {
    esquerda: caixa.esquerda,
    topo: caixa.base - ALTURA_BARRA_PX,
    largura: caixa.direita - caixa.esquerda,
    altura: ALTURA_BARRA_PX,
  };
  return {
    videos: videos.length,
    alvo: videos.indexOf(alvo.video),
    escolhido: ativa === null ? -1 : videos.indexOf(ativa.video),
    janela: { largura: window.innerWidth, altura: window.innerHeight },
    caixa: { largura: Math.round(caixa.direita - caixa.esquerda), altura: Math.round(caixa.base - caixa.topo) },
    motivo,
    pontos: pontosDeAmostraDaBarra(recorte).map((ponto) => descreverPontoDaBarra(alvo.video, ponto.x, ponto.y)),
  };
}

/**
 * O que um ponto de amostra mostra no diagnóstico: a camada que cobre o ponto (com caixa e deslocamento), ou o que pinta
 * ali quando o vídeo está à vista. Só valores de estilo, atributos fixos e números.
 */
function descreverPontoDaBarra(video: HTMLVideoElement, x: number, y: number): PontoDiagnostico | null {
  const cobre = camadaQueCobreNoPonto(video, x, y);
  if (cobre !== null) return descreverCamada(cobre, video, true);
  return descreverCamada(camadaQuePintaNoPonto(x, y), video, false);
}

/** O que um elemento pinta num ponto de amostra (nulo quando nenhum elemento pinta ali). Só valores de estilo e atributos fixos. */
function descreverCamada(no: Element | null, video: HTMLVideoElement, cobre: boolean): PontoDiagnostico | null {
  if (no === null) return null;
  const estilo = window.getComputedStyle(no);
  return {
    tag: tokenSeguro(no.tagName),
    role: tokenSeguro(no.getAttribute('role')),
    testid: tokenSeguro(no.getAttribute('data-testid')),
    fundo: tipoDeFundo(estilo.backgroundImage),
    alfa: alphaDaCor(estilo.backgroundColor),
    opacidade: Number.parseFloat(estilo.opacity),
    pointerEvents: tokenSeguro(estilo.pointerEvents),
    niveis: niveisAcimaDoVideo(video, no),
    cobertura: cobre ? medidaDaCobertura(no, video) : null,
  };
}

/** Caixa da camada que cobre, e o deslocamento do canto dela em relação ao canto do vídeo (só números). */
function medidaDaCobertura(no: Element, video: HTMLVideoElement): CoberturaDiagnostico {
  const caixa = caixaDoElemento(no);
  const caixaDoVideo = caixaDoElemento(video);
  return {
    largura: Math.round(caixa.direita - caixa.esquerda),
    altura: Math.round(caixa.base - caixa.topo),
    difX: Math.round(caixa.esquerda - caixaDoVideo.esquerda),
    difY: Math.round(caixa.topo - caixaDoVideo.topo),
    decorativa: ehCamadaDecorativa(pinturaDaCamada(no)),
  };
}

/** Subidas a partir do vídeo até o primeiro ancestral (ou o próprio vídeo) que contém o elemento. 0 = o próprio vídeo. */
function niveisAcimaDoVideo(video: HTMLVideoElement, no: Element): number {
  let nivel = 0;
  for (let atual: Element | null = video; atual !== null; atual = atual.parentElement) {
    if (atual.contains(no)) return nivel;
    nivel++;
  }
  return -1;
}

/**
 * Acompanhamento leve: a cada 250 ms a posição é conferida enquanto há barra à mostra ou logo após um clique no vídeo.
 * Ampliação por transform não muda o layout (sem ResizeObserver nem scroll), então sem isto a barra ficaria no lugar antigo.
 * Sem barra e sem clique recente, o intervalo para. Não é um laço de quadros.
 */
function ajustarAcompanhamento(): void {
  const precisa = Date.now() < acompanharAte || Array.from(vivas).some((entrada) => !entrada.raiz.hidden);
  if (precisa && intervaloAcompanhar === null) {
    intervaloAcompanhar = window.setInterval(agendarQuadro, INTERVALO_ACOMPANHAMENTO_MS);
  } else if (!precisa && intervaloAcompanhar !== null) {
    window.clearInterval(intervaloAcompanhar);
    intervaloAcompanhar = null;
  }
}

/** Clique ou toque sobre um vídeo: a posição é conferida por JANELA_CLIQUE_MS (o vídeo pode ser ampliado agora). */
/** Botão de som do próprio Instagram: a mudança de mudo que vem dele é escolha do usuário. */
function aoPressionarBotaoDeSom(evento: Event): void {
  const alvo = evento.target instanceof Element ? evento.target : null;
  const botao = alvo?.closest('button, [role="button"]');
  const rotulo = (botao?.getAttribute('aria-label') ?? botao?.querySelector('svg[aria-label]')?.getAttribute('aria-label') ?? '').toLowerCase();
  if (ehRotuloDeSom(rotulo)) {
    marcarMudancaDoUsuario();
  }
}

function aoPressionarVideo(evento: MouseEvent): void {
  const sobreVideo = Array.from(vivas).some(
    (entrada) => entrada.caixaVisivel !== null && ehPontoNaCaixa(evento.clientX, evento.clientY, entrada.caixaVisivel)
  );
  if (!sobreVideo) return;
  acompanharAte = Date.now() + JANELA_CLIQUE_MS;
  ajustarAcompanhamento();
  agendarQuadro();
}

/** Transição ou animação terminou (o vídeo pode ter sido ampliado ou movido): a posição é posta de novo logo depois. */
function aoFimDeMovimento(): void {
  agendarQuadro();
}

/** Mouse na página: guarda a posição. O quadro confere as caixas e decide a barra (ver quadro). */
function aoMoverPonteiro(evento: PointerEvent): void {
  ultimoPonteiro = { x: evento.clientX, y: evento.clientY };
  agendarQuadro();
}

/** Cria um elemento com classe e atributos fixos (valores do próprio código, nunca da página). */
function criarElemento<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  classe: string,
  atributos: Record<string, string> = {}
): HTMLElementTagNameMap[K] {
  const no = document.createElement(tag);
  no.className = classe;
  for (const [nome, valor] of Object.entries(atributos)) {
    no.setAttribute(nome, valor);
  }
  return no;
}

function criarBotao(classe: string, rotulo: string): HTMLButtonElement {
  return criarElemento('button', `ai-botao ${classe}`, { type: 'button', 'aria-label': rotulo, title: rotulo });
}

/** Escreve só quando muda (o tempo atualiza a cada quadro). */
function definirTexto(no: Element, texto: string): void {
  if (no.textContent !== texto) no.textContent = texto;
}

function definirAtributo(no: Element, nome: string, valor: string): void {
  if (no.getAttribute(nome) !== valor) no.setAttribute(nome, valor);
}

function definirVariavelCss(no: HTMLElement, nome: string, valor: string): void {
  if (no.style.getPropertyValue(nome) !== valor) no.style.setProperty(nome, valor);
}

/** Monta a barra (ainda fora da página). Todo texto entra como texto; os ícones são constantes do código. */
function criarControles(video: HTMLVideoElement): Entrada {
  const raiz = criarElemento('div', 'ai-player', {
    [ATRIBUTO_PAPEL]: PAPEL_PLAYER,
    role: 'group',
    'aria-label': 'Controles do vídeo',
  });
  // Escondida até o primeiro quadro posicionar a barra (evita um flash no canto da página).
  raiz.hidden = true;
  const aviso = criarElemento('div', 'ai-aviso', { role: 'status', 'aria-live': 'polite' });
  // Linha fina de progresso: à mostra com o vídeo tocando e o mouse fora (sem bolinha, tempo nem botão).
  const linhaFina = criarElemento('div', 'ai-linha-fina', { 'aria-hidden': 'true' });

  // Linha do tempo: só o slider, de ponta a ponta. O "atual / total" fica na linha de botões, dentro da margem lateral.
  const linhaTempo = criarElemento('div', 'ai-linha-tempo');
  const linha = criarElemento('input', 'ai-linha', {
    type: 'range',
    min: '0',
    max: String(ESCALA_LINHA),
    step: '1',
    value: '0',
    'aria-label': 'Posição no vídeo',
  });
  const tempo = criarElemento('span', 'ai-tempo', { 'aria-live': 'off' });
  const volume = criarElemento('span', 'ai-volume', { 'aria-live': 'off', title: 'Volume (roda do mouse sobre o vídeo)' });
  linhaTempo.append(linha);

  // Botões: play/pause, 2x, tela pequena (picture-in-picture) e Baixar. Volume fica com o próprio vídeo e o Instagram.
  const botoes = criarElemento('div', 'ai-botoes');
  const botaoPlay = criarBotao('ai-play', 'Tocar');
  botaoPlay.innerHTML = svgIcone(CAMINHOS_ICONES.play);
  // Um clique alterna a velocidade (1x → 1,5x → 2x → 1x). O rótulo mostra a atual.
  const botaoVelocidade = criarBotao('ai-velocidade ai-texto', 'Velocidade de reprodução');
  const botaoPequena = criarBotao('ai-pequena', 'Tela pequena (picture-in-picture)');
  botaoPequena.innerHTML = svgIcone(CAMINHOS_ICONES.pequena);

  // Baixar fica na mesma linha. O pedido vai ao processo principal (botao-baixar.ts), pelo canal que já existe.
  const baixar = criarBotaoBaixar({
    aoClicar: pedirDownload,
    aoResultado: (resultado) =>
      mostrarAviso(
        entrada.raiz.isConnected && !entrada.raiz.hidden ? entrada : avisoGlobal(),
        resultado.mensagem,
        resultado.ok ? 'sucesso' : 'erro',
        resultado.ok ? DURACAO_RESULTADO_MS : DURACAO_RESULTADO_ERRO_MS
      ),
    // O andamento aparece no próprio botão e o resultado no aviso acima da barra: a barra não precisa ficar aberta.
    aoMudarOcupacao: () => undefined,
    aoOcupado: (mensagem) => mostrarAviso(entrada, mensagem),
  });

  botoes.append(botaoPlay, botaoVelocidade, botaoPequena, tempo, criarElemento('div', 'ai-espaco'), volume, baixar.elemento);
  const controles = criarElemento('div', 'ai-controles');
  controles.append(linhaTempo, botoes);
  raiz.append(aviso, linhaFina, controles);

  const entrada: Entrada = {
    video,
    raiz,
    aviso,
    linhaFina,
    linha,
    tempo,
    volume,
    botaoPlay,
    botaoVelocidade,
    botaoPequena,
    baixar,
    paisQueCortam: [],
    tamanhoVideo: '',
    caixaVisivel: null,
    aptaParaBarra: false,
    coberturaPontos: null,
    veredito: null,
    coberturaPonteiro: null,
    posicaoAplicada: '',
    escolhaDeVelocidade: false,
    iniciouEm: Date.now(),
    arrastando: false,
    temporizadorAviso: null,
    observador: null,
    paiObservado: null,
    desligar: [],
  };
  return entrada;
}

let avisoGlobalAtual: Pick<Entrada, 'aviso' | 'temporizadorAviso'> | null = null;

/** Aviso fixo na página, para o resultado do Baixar que chega depois de a barra sair da tela. */
function avisoGlobal(): Pick<Entrada, 'aviso' | 'temporizadorAviso'> {
  if (avisoGlobalAtual === null || !avisoGlobalAtual.aviso.isConnected) {
    const aviso = criarElemento('div', 'ai-aviso ai-aviso-global', {
      [ATRIBUTO_PAPEL]: PAPEL_AVISO_GLOBAL,
      role: 'status',
      'aria-live': 'polite',
    });
    document.body.append(aviso);
    avisoGlobalAtual = { aviso, temporizadorAviso: null };
  }
  return avisoGlobalAtual;
}

/** Pedido do botão Baixar (barra ou pílula): o processo principal lê a página aberta e responde ok ou erro. */
function pedirDownload(): Promise<ResultadoDownload> {
  const pedido = aoBaixarPedido;
  return pedido !== null ? pedido() : Promise.resolve({ ok: false, mensagem: 'Download indisponível nesta página.' });
}

/**
 * Pílula de Baixar para rota de mídia sem barra de vídeo: canto inferior direito, como antes. Usa o mesmo botão e o
 * mesmo aviso da barra. Nasce escondida; quem decide quando aparece é atualizarPilula.
 */
function criarPilula(): Pilula {
  const raiz = criarElemento('div', 'ai-pilula', {
    [ATRIBUTO_PAPEL]: PAPEL_PILULA,
    role: 'group',
    'aria-label': 'Baixar mídia',
  });
  raiz.hidden = true;
  const aviso = criarElemento('div', 'ai-aviso', { role: 'status', 'aria-live': 'polite' });
  const pilula: Pilula = {
    raiz,
    aviso,
    baixar: criarBotaoBaixar(
      {
        aoClicar: pedirDownload,
        aoResultado: (resultado) =>
          mostrarAviso(
            pilula,
            resultado.mensagem,
            resultado.ok ? 'sucesso' : 'erro',
            resultado.ok ? DURACAO_RESULTADO_MS : DURACAO_RESULTADO_ERRO_MS
          ),
        // A pílula não tem barra para se abrir: o andamento aparece no próprio botão.
        aoMudarOcupacao: () => undefined,
        aoOcupado: (mensagem) => mostrarAviso(pilula, mensagem),
      },
      PAPEL_BOTAO_PILULA
    ),
    temporizadorAviso: null,
  };
  raiz.append(aviso, pilula.baixar.elemento);
  return pilula;
}

/** Cria a pílula na primeira vez que a página precisa dela. */
function garantirPilula(): Pilula {
  if (pilulaDeBaixar === null) {
    pilulaDeBaixar = criarPilula();
    (document.body ?? document.documentElement).appendChild(pilulaDeBaixar.raiz);
  }
  return pilulaDeBaixar;
}

/** A pílula aparece só em rota de mídia e sem barra aberta: com barra, o Baixar fica dentro dela. */
function atualizarPilula(alvo: Pilula): void {
  alvo.baixar.atualizarRota(location.pathname);
  const barraAberta = Array.from(vivas).some((entrada) => !entrada.raiz.hidden);
  const oculta = barraAberta || alvo.baixar.elemento.hidden;
  if (alvo.raiz.hidden !== oculta) alvo.raiz.hidden = oculta;
}

/** Registra um ouvinte e guarda como desfazê-lo, para limpar quando o vídeo sair da página. */
function ouvir(
  entrada: Entrada,
  alvo: EventTarget,
  tipo: string,
  ouvinte: EventListener,
  opcoes?: AddEventListenerOptions
): void {
  alvo.addEventListener(tipo, ouvinte, opcoes);
  entrada.desligar.push(() => alvo.removeEventListener(tipo, ouvinte, opcoes));
}

/** Põe a barra de um vídeo visível que ainda não tem uma. Um vídeo só ganha uma barra. */
function montarEntrada(video: HTMLVideoElement): void {
  instalarEstilo();
  const entrada = criarControles(video);
  (document.body ?? document.documentElement).appendChild(entrada.raiz);
  porVideo.set(video, entrada);
  vivas.add(entrada);
  ligarControles(entrada);
  entrada.tamanhoVideo = tamanhoDoVideo(video);
  entrada.paisQueCortam = paisQueCortam(video);
  observarTamanho(entrada);
  aplicarPreferencias(entrada);
  atualizarInterface(entrada);
  atualizarVisibilidadeControles(entrada);
  agendarQuadro();
}

/** Vídeo e contêiner dele são observados: quando mudam de tamanho (ao ampliar, por exemplo), a barra é posta de novo. */
function observarTamanho(entrada: Entrada): void {
  if (typeof ResizeObserver !== 'function') return;
  const observador = new ResizeObserver(aoMudarTamanho);
  observador.observe(entrada.video);
  entrada.observador = observador;
  atualizarObservacaoDoPai(entrada);
}

/** O observador passa a olhar o contêiner atual do vídeo (o vídeo pode ter sido movido para outro contêiner). */
function atualizarObservacaoDoPai(entrada: Entrada): void {
  const observador = entrada.observador;
  const pai = entrada.video.parentElement;
  if (observador === null || pai === entrada.paiObservado) return;
  if (entrada.paiObservado !== null) observador.unobserve(entrada.paiObservado);
  entrada.paiObservado = pai;
  if (pai !== null) observador.observe(pai);
}

/** Vídeo ou contêiner mudou de tamanho: a barra e os cortes são conferidos de novo. */
function aoMudarTamanho(): void {
  for (const entrada of Array.from(vivas)) {
    const alvo = entrada.video.getBoundingClientRect();
    const tamanho = `${Math.round(alvo.width)}x${Math.round(alvo.height)}`;
    if (tamanho !== entrada.tamanhoVideo || entrada.video.parentElement !== entrada.paiObservado) {
      entrada.tamanhoVideo = tamanho;
      entrada.paisQueCortam = paisQueCortam(entrada.video);
      atualizarObservacaoDoPai(entrada);
      entrada.coberturaPontos = null;
      entrada.coberturaPonteiro = null;
    }
  }
  agendarQuadro();
  agendarVarredura();
}

/** Tira a entrada de um vídeo que saiu da página: ouvintes, observador, aviso, barra e registros. */
function desmontar(entrada: Entrada): void {
  for (const desligar of entrada.desligar) {
    desligar();
  }
  entrada.desligar = [];
  entrada.observador?.disconnect();
  entrada.observador = null;
  entrada.paiObservado = null;
  if (entrada.temporizadorAviso !== null) {
    window.clearTimeout(entrada.temporizadorAviso);
    entrada.temporizadorAviso = null;
  }
  // A revisão de cobertura é uma só, para todos os vídeos: a passada que a saída pede (agendarQuadro) põe a dos outros de novo.
  if (revisaoCobertura !== null) {
    window.clearTimeout(revisaoCobertura.id);
    revisaoCobertura = null;
  }
  entrada.raiz.remove();
  vivas.delete(entrada);
  porVideo.delete(entrada.video);
  if (videoSobMouse === entrada.video) {
    videoSobMouse = null;
  }
}

/** Tira a barra dos vídeos que saíram da página (ou foram trocados por outro). Devolve true se alguma saiu. */
function desmontarVideosSoltos(): boolean {
  let saiu = false;
  for (const entrada of Array.from(vivas)) {
    if (!entrada.video.isConnected) {
      desmontar(entrada);
      saiu = true;
    }
  }
  return saiu;
}

/**
 * Uma passada: tira os vídeos que saíram da página, confere se algum vídeo mudou de lugar ou de tamanho e monta a
 * barra dos vídeos visíveis que ainda não têm uma. Cada vídeo ganha uma barra só (a entrada fica no WeakMap).
 * Só lê retângulos; os contêineres são relidos (getComputedStyle) só quando o tamanho do vídeo muda.
 * Pede quadro só quando algo mudou: barra nova ou saída, vídeo mexido ou rota trocada.
 */
function varrer(): void {
  let mudou = false;
  try {
    if (desmontarVideosSoltos()) mudou = true;
    for (const entrada of Array.from(vivas)) {
      const tamanho = tamanhoDoVideo(entrada.video);
      if (tamanho !== entrada.tamanhoVideo) {
        entrada.tamanhoVideo = tamanho;
        entrada.paisQueCortam = paisQueCortam(entrada.video);
      }
      atualizarObservacaoDoPai(entrada);
      const caixa = caixaVisivelDoVideo(entrada);
      if (!mesmaCaixa(caixa, entrada.caixaVisivel)) mudou = true;
      // A varredura confere a cobertura de novo, e o ponteiro também: a página pode ter trazido uma camada nova sem mexer na caixa.
      entrada.coberturaPonteiro = null;
      // Outra camada passou a cobrir o vídeo (ou deixou de cobri-lo): a barra é escolhida de novo num quadro.
      if ((recorteDaBarra(entrada, caixa, true) !== null) !== entrada.aptaParaBarra) mudou = true;
    }
    for (const video of Array.from(document.querySelectorAll('video'))) {
      if (!porVideo.has(video) && ehVideoVisivel(video)) {
        montarEntrada(video);
        mudou = true;
      }
    }
  } catch {
    // A página mudou no meio da varredura. A próxima passada tenta de novo.
    mudou = true;
  }
  if (location.pathname !== rotaVista) mudou = true;
  if (mudou) agendarQuadro();
  else quadrosEmMovimento = 0;
}

function instalarEstilo(): void {
  if (document.getElementById(ID_ESTILO) !== null) {
    return;
  }
  const estilo = document.createElement('style');
  estilo.id = ID_ESTILO;
  estilo.textContent = ESTILO_PLAYER;
  (document.head ?? document.documentElement).appendChild(estilo);
  // Com CSP que bloqueia <style>, a folha não entra (sheet fica nulo). Nesse caso pede ao processo principal.
  if (estilo.sheet === null && aoBloquearEstilo !== null && !estiloPedidoAoPrincipal) {
    estiloPedidoAoPrincipal = true;
    aoBloquearEstilo(ESTILO_PLAYER);
  }
}

/** Mudança na página que não veio da própria barra (o tempo e o aviso mudam o tempo todo). */
function aoMudarPagina(mutacoes: MutationRecord[]): void {
  // Vídeo removido da página: a barra dele sai já, sem esperar a varredura.
  if (mutacoes.some((mutacao) => mutacao.removedNodes.length > 0) && desmontarVideosSoltos()) agendarQuadro();
  if (mutacoes.every((mutacao) => dentroDeElementoNosso(mutacao.target))) {
    return;
  }
  agendarVarredura();
}

/** Liga os controles da barra e os eventos do vídeo. Os cliques da barra não chegam à página. */
function ligarControles(entrada: Entrada): void {
  const { video, raiz, linha, botaoPlay, botaoVelocidade, botaoPequena } = entrada;

  // A página não recebe os cliques nem os toques da barra: clicar num botão não pausa o vídeo nem fecha nada.
  for (const tipo of ['click', 'dblclick', 'pointerdown', 'pointerup', 'mousedown', 'mouseup']) {
    ouvir(entrada, raiz, tipo, (evento) => evento.stopPropagation());
  }

  ouvir(entrada, botaoPlay, 'click', () => {
    if (entrada.video.paused) {
      void entrada.video.play();
    } else {
      entrada.video.pause();
    }
  });

  // Linha do tempo: arrastar busca. Enquanto o usuário arrasta, a barra não sobrescreve a posição.
  ouvir(entrada, linha, 'pointerdown', () => {
    entrada.arrastando = true;
    atualizarVisibilidadeControles(entrada);
  });
  ouvir(entrada, linha, 'input', () => {
    video.currentTime = tempoDaLinha(Number(linha.value), video.duration);
    definirVariavelCss(linha, '--ai-p', `${(Number(linha.value) / ESCALA_LINHA) * 100}%`);
    atualizarInterface(entrada);
  });
  const soltar = (): void => {
    if (!entrada.arrastando) return;
    entrada.arrastando = false;
    atualizarVisibilidadeControles(entrada);
  };
  ouvir(entrada, linha, 'change', soltar);
  ouvir(entrada, linha, 'pointerup', soltar);
  // Soltar o botão fora da barra também termina o arrasto.
  ouvir(entrada, document, 'pointerup', soltar);

  ouvir(entrada, botaoVelocidade, 'click', () => alternarVelocidade(entrada));
  ouvir(entrada, botaoPequena, 'click', () => {
    void alternarPequena(entrada);
  });

  // Foco de teclado dentro da barra a mantém à mostra; ao sair, ela volta ao que o mouse e o vídeo mandam.
  ouvir(entrada, raiz, 'focusin', () => atualizarVisibilidadeControles(entrada));
  ouvir(entrada, raiz, 'focusout', () => atualizarVisibilidadeControles(entrada));

  // Cada carregamento é um vídeo novo: a escolha de velocidade da vez anterior não vale mais.
  ouvir(entrada, video, 'loadstart', () => {
    entrada.escolhaDeVelocidade = false;
    entrada.iniciouEm = Date.now();
    aplicarPreferencias(entrada);
    atualizarInterface(entrada);
  });
  ouvir(entrada, video, 'loadedmetadata', () => {
    aplicarPreferencias(entrada);
    atualizarInterface(entrada);
    agendarVarredura();
  });
  ouvir(entrada, video, 'play', () => {
    entrada.iniciouEm = Date.now();
    aplicarPreferencias(entrada);
    atualizarInterface(entrada);
    atualizarVisibilidadeControles(entrada);
    agendarQuadro();
  });
  // Volume ou mudo mudou fora da barra: pelo controle do Instagram (vale para todos os vídeos) ou pela própria
  // página ao trocar de Reels (o volume escolhido é posto de volta).
  ouvir(entrada, video, 'volumechange', () => aoMudarVolume(entrada));
  // O Instagram reaplica a velocidade 1x às vezes: volta à padrão, a menos que o usuário tenha escolhido outra.
  ouvir(entrada, video, 'ratechange', () => {
    if (!entrada.escolhaDeVelocidade && video.playbackRate !== configuracao.velocidadePadrao) {
      video.playbackRate = configuracao.velocidadePadrao;
    }
    atualizarInterface(entrada);
  });
  // Tela pequena: o botão acompanha a entrada e a saída do picture-in-picture.
  ouvir(entrada, video, 'enterpictureinpicture', () => atualizarInterface(entrada));
  ouvir(entrada, video, 'leavepictureinpicture', () => atualizarInterface(entrada));
  // Tempo e estado do vídeo: a linha do tempo acompanha o vídeo por aqui, sem quadro contínuo.
  for (const tipo of ['pause', 'ended', 'timeupdate', 'durationchange', 'seeking', 'seeked', 'emptied']) {
    ouvir(entrada, video, tipo, () => {
      atualizarInterface(entrada);
      atualizarVisibilidadeControles(entrada);
      agendarQuadro();
    });
  }
}

/**
 * A barra completa (linha do tempo, 2x, tela pequena e Baixar) aparece com o mouse sobre o vídeo ou com o vídeo pausado.
 * Arrasto da linha e foco de teclado dentro da barra também a mantêm. Vídeo tocando com o mouse fora: só a linha fina.
 */
function atualizarVisibilidadeControles(entrada: Entrada): void {
  const ativo = document.activeElement;
  const focoPorTeclado = ativo !== null && entrada.raiz.contains(ativo) && ativo.matches(':focus-visible');
  const modo = modoDaBarra({
    mouseSobreVideo: videoSobMouse === entrada.video,
    pausado: entrada.video.paused,
    arrastando: entrada.arrastando,
    focoNoPlayer: focoPorTeclado,
  });
  entrada.raiz.classList.toggle('ai-visivel', modo === 'completa');
}

/**
 * Velocidade padrão (se o usuário não escolheu outra neste vídeo), mudo e volume lembrados.
 * Mudo só vale como escolha do usuário quando ele mexeu no mudo; antes disso, "som ligado por padrão" desmuta.
 */
function aplicarPreferencias(entrada: Entrada): void {
  const { video } = entrada;
  if (!entrada.escolhaDeVelocidade && video.playbackRate !== configuracao.velocidadePadrao) {
    video.playbackRate = configuracao.velocidadePadrao;
  }
  if (preferencias.mudo !== undefined) {
    if (video.muted !== preferencias.mudo) {
      video.muted = preferencias.mudo;
    }
  } else if (configuracao.somLigadoPadrao && video.muted) {
    video.muted = false;
  }
  if (preferencias.volume !== undefined && Math.abs(video.volume - preferencias.volume) > 0.001) {
    video.volume = preferencias.volume;
  }
}

/** Reflete o estado do vídeo nos controles. Não altera o vídeo. */
function atualizarInterface(entrada: Entrada): void {
  const { video } = entrada;
  const duracao = video.duration;
  const duracaoValida = Number.isFinite(duracao) && duracao > 0;

  const pausado = video.paused;
  const iconePlay = svgIcone(pausado ? CAMINHOS_ICONES.play : CAMINHOS_ICONES.pausa);
  if (entrada.botaoPlay.innerHTML !== iconePlay) entrada.botaoPlay.innerHTML = iconePlay;
  const rotuloPlay = pausado ? 'Tocar' : 'Pausar';
  definirAtributo(entrada.botaoPlay, 'aria-label', rotuloPlay);
  definirAtributo(entrada.botaoPlay, 'title', rotuloPlay);

  definirTexto(entrada.tempo, rotuloTempo(video.currentTime, duracao));
  const porcentagem = video.muted ? 0 : Math.round(video.volume * 100);
  definirTexto(entrada.volume, `${porcentagem === 0 ? '🔇' : porcentagem < 50 ? '🔉' : '🔊'} ${porcentagem}%`);
  if (entrada.linha.disabled !== !duracaoValida) entrada.linha.disabled = !duracaoValida;
  // Linha fina e linha do tempo mostram o mesmo progresso (a linha do tempo só fica parada se o usuário a arrastar).
  const valor = valorDaLinha(video.currentTime, duracao);
  definirVariavelCss(entrada.linhaFina, '--ai-p', `${(valor / ESCALA_LINHA) * 100}%`);
  if (!entrada.arrastando) {
    if (entrada.linha.value !== String(valor)) entrada.linha.value = String(valor);
    definirVariavelCss(entrada.linha, '--ai-p', `${(valor / ESCALA_LINHA) * 100}%`);
  }

  const rotulo = rotuloVelocidade(video.playbackRate);
  definirTexto(entrada.botaoVelocidade, rotulo);
  definirAtributo(entrada.botaoVelocidade, 'aria-label', `Velocidade de reprodução: ${rotulo}`);

  definirAtributo(entrada.botaoPequena, 'aria-pressed', String(document.pictureInPictureElement === video));
}

/**
 * Aviso curto logo acima da barra ou da pílula ("2x", "Volume 40%", resultado do download). Some sozinho depois de
 * pouco tempo.
 */
function mostrarAviso(
  alvo: Pick<Entrada, 'aviso' | 'temporizadorAviso'>,
  mensagem: string,
  tipo: TipoAviso = 'normal',
  duracao = DURACAO_AVISO_MS
): void {
  alvo.aviso.textContent = mensagem;
  alvo.aviso.classList.toggle('ai-aviso-erro', tipo === 'erro');
  alvo.aviso.classList.toggle('ai-aviso-sucesso', tipo === 'sucesso');
  alvo.aviso.classList.add('ai-aviso-visivel');
  if (alvo.temporizadorAviso !== null) {
    window.clearTimeout(alvo.temporizadorAviso);
  }
  alvo.temporizadorAviso = window.setTimeout(() => {
    alvo.temporizadorAviso = null;
    alvo.aviso.classList.remove('ai-aviso-visivel');
  }, duracao);
}

function definirVelocidade(entrada: Entrada, velocidade: number): void {
  if (!Number.isFinite(velocidade)) {
    return;
  }
  entrada.escolhaDeVelocidade = true;
  entrada.video.playbackRate = velocidade;
  mostrarAviso(entrada, rotuloVelocidade(velocidade));
  atualizarInterface(entrada);
}

function definirVolume(entrada: Entrada, valor: number): void {
  const { video } = entrada;
  const estavaMudo = video.muted;
  const novo = limitarVolume(valor);
  marcarMudancaDoUsuario();
  video.volume = novo;
  if (novo > 0) {
    video.muted = false;
  }
  preferencias = {
    ...preferencias,
    volume: novo,
    ...(video.muted !== estavaMudo ? { mudo: video.muted } : {}),
  };
  salvarPreferencias();
  mostrarAviso(entrada, rotuloVolume(novo));
  atualizarInterface(entrada);
}

/** Volume e mudo do vídeo já batem com o escolhido pelo usuário (ou nada foi escolhido ainda). */
function volumeIgualAoEscolhido(video: HTMLVideoElement): boolean {
  const volumeIgual = preferencias.volume === undefined || Math.abs(video.volume - preferencias.volume) < 0.001;
  const mudoIgual = preferencias.mudo === undefined || video.muted === preferencias.mudo;
  return volumeIgual && mudoIgual;
}

/** Aplica o volume escolhido a todos os vídeos da página, menos o de origem. */
function propagarVolume(origem: Entrada): void {
  for (const outra of Array.from(vivas)) {
    if (outra !== origem) aplicarPreferencias(outra);
  }
}

/**
 * Volume ou mudo mudou fora da barra. Do usuário (controle do Instagram, botão de som ou tecla): vira o volume de todos os
 * vídeos e fica guardado, mesmo sem escolha anterior. Da página (o Instagram pondo o volume dele no Reels novo): o volume
 * escolhido volta. Gesto marcado (mudancaFoiDoUsuario) conta como do usuário mesmo logo depois do carregamento, quando a
 * carência trataria a mudança como da página.
 */
function aoMudarVolume(entrada: Entrada): void {
  const { video } = entrada;
  const origem = mudancaFoiDoUsuario()
    ? 'usuario'
    : origemDaMudancaDeVolume({
        agora: Date.now(),
        ultimaInteracao,
        ponteiroPressionado,
        iniciouEm: entrada.iniciouEm,
      });
  if (origem === 'usuario') {
    preferencias = { ...preferencias, volume: limitarVolume(video.volume), mudo: video.muted };
    salvarPreferencias();
    propagarVolume(entrada);
  } else if (!volumeIgualAoEscolhido(video)) {
    aplicarPreferencias(entrada);
  }
  atualizarInterface(entrada);
}

/** Clique, toque ou tecla do usuário: marca a hora (ver origemDaMudancaDeVolume). Eventos sintéticos não contam. */
function aoInteragir(evento: Event): void {
  if (!evento.isTrusted) return;
  ultimaInteracao = Date.now();
  if (evento.type === 'pointerdown') ponteiroPressionado = true;
  if (evento.type === 'pointerup' || evento.type === 'pointercancel') ponteiroPressionado = false;
}

function alternarMudo(entrada: Entrada): void {
  const { video } = entrada;
  marcarMudancaDoUsuario();
  video.muted = !video.muted;
  preferencias = { ...preferencias, mudo: video.muted };
  salvarPreferencias();
  mostrarAviso(entrada, video.muted ? 'Mudo' : 'Com som');
  atualizarInterface(entrada);
}

function alternarReproducao(entrada: Entrada): void {
  const { video } = entrada;
  if (video.paused) {
    video.play().catch(() => mostrarAviso(entrada, 'Não consegui tocar este vídeo.', 'erro'));
  } else {
    video.pause();
  }
}

function alternarRepetir(entrada: Entrada): void {
  entrada.video.loop = !entrada.video.loop;
  mostrarAviso(entrada, entrada.video.loop ? 'Repetir ligado' : 'Repetir desligado');
  atualizarInterface(entrada);
}

/** Tela pequena (picture in picture). Quando o navegador recusa, o aviso diz o que aconteceu. */
async function alternarPequena(entrada: Entrada): Promise<void> {
  try {
    if (document.pictureInPictureElement === entrada.video) {
      await document.exitPictureInPicture();
    } else {
      await entrada.video.requestPictureInPicture();
    }
  } catch {
    mostrarAviso(entrada, 'Não consegui abrir a tela pequena.', 'erro');
  }
  atualizarInterface(entrada);
}

/** Botão de velocidade: vai para a próxima da lista (1x → 1,5x → 2x → 1x). */
function alternarVelocidade(entrada: Entrada): void {
  definirVelocidade(entrada, proximaVelocidadeDoCiclo(entrada.video.playbackRate));
}

/** Vídeo cujo foco (ou cuja barra com foco) recebe a tecla. Nulo quando o foco não está no player. */
function entradaComFoco(foco: Element | null): Entrada | null {
  if (foco === null) {
    return null;
  }
  for (const entrada of Array.from(vivas)) {
    if (foco === entrada.video || entrada.raiz.contains(foco)) {
      return entrada;
    }
  }
  return null;
}

/** Vídeo sob o mouse, se ele ainda estiver na página. */
function entradaSobMouse(): Entrada | null {
  if (videoSobMouse === null || !videoSobMouse.isConnected) {
    return null;
  }
  return porVideo.get(videoSobMouse) ?? null;
}

function executarAcao(entrada: Entrada, acao: AcaoTeclado): void {
  const { video } = entrada;
  switch (acao.tipo) {
    case 'tempo':
      video.currentTime = tempoComPasso(video.currentTime, acao.segundos, video.duration);
      break;
    case 'volume':
      definirVolume(entrada, video.volume + acao.delta);
      break;
    case 'velocidade':
      definirVelocidade(entrada, proximaVelocidade(video.playbackRate, acao.direcao));
      break;
    case 'mudo':
      alternarMudo(entrada);
      break;
    case 'playPausa':
      alternarReproducao(entrada);
      break;
    case 'pequena':
      void alternarPequena(entrada);
      break;
    case 'repetir':
      alternarRepetir(entrada);
      break;
  }
}

/**
 * Campo de texto, seletor ou botão da página (fora da barra do player): a tecla é dele, não do player.
 * Os campos da própria barra (linha e volume) também contam como campo: as setas deles já são nativas.
 */
function ehAlheio(alvo: EventTarget | null): boolean {
  if (!(alvo instanceof HTMLElement)) {
    return false;
  }
  if (alvo.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo.tagName)) {
    return true;
  }
  const ehBotao = alvo.tagName === 'BUTTON' || alvo.getAttribute('role') === 'button';
  return ehBotao && alvo.closest(`[${ATRIBUTO_PAPEL}]`) === null;
}

/** Foco num botão ou controle nosso (barra ou pílula): a tecla Espaço é dele, não do vídeo. */
function ehControleNosso(foco: Element | null): boolean {
  return foco !== null && foco.closest(`[${ATRIBUTO_PAPEL}]`) !== null;
}

/**
 * Atalho de teclado do player. Só age com o mouse sobre o vídeo ou com o foco no player, nunca com foco alheio
 * (ver teclaDoPlayerAtiva). Tecla que o player não trata segue para a página sem preventDefault.
 */
function aoTecla(evento: KeyboardEvent): void {
  if (evento.ctrlKey || evento.metaKey || evento.altKey) {
    return;
  }
  const foco = document.activeElement;
  const comFoco = entradaComFoco(foco);
  const sobMouse = entradaSobMouse();
  const controle = ehControleNosso(foco);
  const permitido = teclaDoPlayerAtiva({
    tecla: evento.key,
    shift: evento.shiftKey,
    mouseSobreVideo: sobMouse !== null,
    focoNoPlayer: comFoco !== null,
    focoAlheio: ehAlheio(evento.target) || ehAlheio(foco),
    focoNoControle: controle,
    setasDaPagina: rotaComSetasDaPagina(location.pathname),
  });
  const acao = acaoDoTeclado(evento.key, evento.shiftKey);
  const entrada = comFoco ?? sobMouse;
  if (!permitido || acao === null || entrada === null) {
    // Espaço com foco num botão nosso é do botão: a página não recebe a tecla e o clique do botão segue normal.
    if (controle && evento.key === ' ') evento.stopPropagation();
    return;
  }
  evento.preventDefault();
  evento.stopPropagation();
  executarAcao(entrada, acao);
}

/** Observa a página até o documento existir (o preload roda antes do <body>). */
function observarPagina(): void {
  const raiz: Element | null = document.documentElement;
  if (raiz === null) {
    document.addEventListener('DOMContentLoaded', observarPagina, { once: true });
    return;
  }
  new MutationObserver(aoMudarPagina).observe(raiz, { childList: true, subtree: true });
  instalarEstilo();
  agendarVarredura();
}

/**
 * Liga o player. Chamado pelo preload da página do Instagram. Chamadas seguintes trocam a configuração e aplicam
 * na hora aos vídeos que já estão na página. configuracao.velocidadePadrao vale para todo vídeo novo;
 * somLigadoPadrao desmuta o vídeo (quando o usuário não escolheu o mudo antes).
 */
export function iniciarPlayer(config: ConfigPlayer, opcoes: OpcoesPlayer = {}): void {
  configuracao = validarConfig(config);
  aoBloquearEstilo = opcoes.aoBloquearEstilo ?? aoBloquearEstilo;
  aoBaixarPedido = opcoes.aoBaixar ?? aoBaixarPedido;
  aoDiagnosticarBarra = opcoes.aoDiagnosticarBarra ?? aoDiagnosticarBarra;
  if (iniciado) {
    for (const entrada of Array.from(vivas)) {
      aplicarPreferencias(entrada);
      atualizarInterface(entrada);
    }
    return;
  }
  iniciado = true;
  preferencias = lerPreferencias();
  window.addEventListener('keydown', aoTecla, true);
  for (const tipo of ['pointerdown', 'pointerup', 'pointercancel', 'keydown']) {
    window.addEventListener(tipo, aoInteragir, { capture: true, passive: true });
  }
  // Outra aba da mesma conta mudou o volume: vale aqui também.
  window.addEventListener('storage', (evento) => {
    if (evento.key !== CHAVE_PREFERENCIAS) return;
    preferencias = lerPreferencias();
    for (const entrada of Array.from(vivas)) aplicarPreferencias(entrada);
  });
  // Mouse sobre o vídeo: conferido pela posição, então vale mesmo com camada do Instagram por cima do vídeo.
  window.addEventListener('pointermove', aoMoverPonteiro, { capture: true, passive: true });
  document.documentElement.addEventListener('pointerleave', () => {
    ultimoPonteiro = null;
    agendarQuadro();
  });
  window.addEventListener('scroll', agendarQuadro, { capture: true, passive: true });
  window.addEventListener('resize', agendarVarredura);
  window.addEventListener('popstate', agendarVarredura);
  window.addEventListener('load', agendarVarredura);
  // Transição ou animação CSS começou (o vídeo pode estar saindo do lugar): confere a posição já.
  window.addEventListener('transitionrun', agendarVarredura, true);
  window.addEventListener('animationstart', agendarVarredura, true);
  // Transição ou animação que termina, e clique ou toque sobre o vídeo: a posição é conferida de novo logo depois.
  document.addEventListener('transitionend', aoFimDeMovimento, true);
  document.addEventListener('animationend', aoFimDeMovimento, true);
  window.addEventListener('pointerdown', aoPressionarVideo, true);
  window.addEventListener('pointerdown', aoPressionarBotaoDeSom, true);
  // Clique (mouse ou teclado) também conta: o teclado não gera pointerdown.
  window.addEventListener('click', aoPressionarBotaoDeSom, true);
  window.addEventListener('click', aoPressionarVideo, true);
  // Varredura de garantia, leve: pega vídeo que apareceu ou mudou de lugar sem mudança de nós (só retângulos).
  window.setInterval(agendarVarredura, INTERVALO_VARREDURA_MS);
  observarPagina();
}
