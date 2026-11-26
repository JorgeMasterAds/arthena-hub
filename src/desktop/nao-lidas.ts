/**
 * Contador de mensagens não lidas do processo principal.
 *
 * Cada conta do WhatsApp tem duas fontes: o título da página ("(N) WhatsApp", pelo evento page-title-updated) e a
 * contagem de badges lida pela página do WhatsApp (canal whatsapp:nao-lidas). O valor da conta é o maior dos dois, e o
 * total soma as contas. A conta do Telegram usa só o título, com outro leitor (lerContagemDoTituloTelegram).
 *
 * As funções puras (sem Electron) são testadas em tests/unitarios/nao-lidas.teste.ts. O serviço só guarda os
 * valores e chama as dependências recebidas: painel, notificação e ícone ficam fora daqui.
 * Nenhum dado de mensagem entra aqui: só números, ids de conta e nomes de evento.
 */
import { deflateSync } from 'node:zlib';
import type { ContaId, EstadoNaoLidas } from '../core/tipos';

/** Maior contagem aceita. Acima disso o valor é cortado, para um número absurdo não ir para o badge. */
export const LIMITE_CONTAGEM = 100000;
/** Tempo sem mudanças para publicar o estado (debounce). */
const INTERVALO_PUBLICACAO_MS = 300;
/**
 * Tempo, depois de a conta ser aberta, em que o contador só acerta o valor sem notificar.
 * Sem isso, abrir o app avisaria as mensagens que já estavam não lidas.
 */
const CARENCIA_INICIAL_MS = 20000;
/** Lado do ícone da barra de tarefas, em pixels. */
const TAMANHO_ICONE = 32;
/** Raio do círculo do ícone, em pixels. */
const RAIO_ICONE = 15.5;
/** Cor do círculo do ícone (#128C7E). O número sai em branco. */
const COR_ICONE: readonly [number, number, number] = [18, 140, 126];
const ASSINATURA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Normaliza uma contagem: número finito, inteiro, não negativo e até o limite. Qualquer outro valor vira 0. */
function normalizarContagem(valor: number): number {
  return Number.isFinite(valor) && valor > 0 ? Math.min(Math.floor(valor), LIMITE_CONTAGEM) : 0;
}

function contagemValida(valor: unknown): valor is number {
  return typeof valor === 'number' && Number.isInteger(valor) && valor >= 0 && valor <= LIMITE_CONTAGEM;
}

/** Número de não lidas informado pelo título da página: "(N) WhatsApp" dá N. Sem esse prefixo, 0. */
export function lerContagemDoTitulo(titulo: string): number {
  if (typeof titulo !== 'string') {
    return 0;
  }
  const achado = /^\((\d+)\)/.exec(titulo);
  return achado === null ? 0 : normalizarContagem(Number(achado[1]));
}

/** Contagem final de uma conta: o maior valor entre o título da página e a contagem lida pela página. */
export function combinarContagem(doTitulo: number, daPagina: number): number {
  return Math.max(normalizarContagem(doTitulo), normalizarContagem(daPagina));
}

/** Soma das não lidas de todas as contas. */
export function totalDasContas(porConta: Record<ContaId, number>): number {
  return Object.values(porConta).reduce((soma, contagem) => soma + normalizarContagem(contagem), 0);
}

/** Texto do badge: o número até 99; acima disso, "99+". */
export function rotuloDoBadge(numero: number): string {
  const contagem = normalizarContagem(numero);
  return contagem > 99 ? '99+' : String(contagem);
}

/** Descrição do ícone da barra de tarefas (Windows), para leitores de tela. */
export function descreverNaoLidas(total: number): string {
  const contagem = normalizarContagem(total);
  return contagem === 1 ? '1 mensagem não lida' : `${contagem} mensagens não lidas`;
}

/** Lê a quantidade enviada pela página do WhatsApp. Qualquer valor fora de inteiro entre 0 e o limite é recusado. */
export function lerQuantidadeDaPagina(dados: unknown): number | null {
  if (typeof dados !== 'object' || dados === null) {
    return null;
  }
  const quantidade = (dados as Record<string, unknown>).quantidade;
  return contagemValida(quantidade) ? quantidade : null;
}

export interface DadosDecisaoNotificacao {
  /** Contagem da conta na última vez que o estado foi publicado. */
  anterior: number;
  atual: number;
  /** A conta é a que está aberta na tela. */
  contaAtiva: boolean;
  /** A conta tem a notificação desligada nas preferências. */
  notificacoesDesligadas: boolean;
}

/** Notifica só quando o contador da conta aumenta, a conta está em segundo plano e a notificação não está desligada. */
export function decidirNotificacao(dados: DadosDecisaoNotificacao): boolean {
  return (
    normalizarContagem(dados.atual) > normalizarContagem(dados.anterior) &&
    !dados.contaAtiva &&
    !dados.notificacoesDesligadas
  );
}

// ---------- Ícone do badge (PNG sem dependências) ----------

/** Fonte de mapa de bits 3x5 para os dígitos e o sinal de mais ("99+"). '#' é pixel aceso. */
const FONTE_DIGITOS: Readonly<Record<string, readonly string[]>> = {
  '0': ['###', '# #', '# #', '# #', '###'],
  '1': [' # ', '## ', ' # ', ' # ', '###'],
  '2': ['###', '  #', '###', '#  ', '###'],
  '3': ['###', '  #', '###', '  #', '###'],
  '4': ['# #', '# #', '###', '  #', '  #'],
  '5': ['###', '#  ', '###', '  #', '###'],
  '6': ['###', '#  ', '###', '# #', '###'],
  '7': ['###', '  #', '  #', '  #', '  #'],
  '8': ['###', '# #', '###', '# #', '###'],
  '9': ['###', '# #', '###', '  #', '###'],
  '+': ['   ', ' # ', '###', ' # ', '   '],
};

function criarTabelaCrc(): Uint32Array {
  const tabela = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tabela[n] = c >>> 0;
  }
  return tabela;
}

const TABELA_CRC = criarTabelaCrc();

/** CRC-32 do PNG (polinômio padrão). */
function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = TABELA_CRC[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Bloco do PNG: comprimento, tipo, dados e CRC do tipo somado aos dados. */
function criarBloco(tipo: string, dados: Buffer): Buffer {
  const comprimento = Buffer.alloc(4);
  comprimento.writeUInt32BE(dados.length, 0);
  const tipoBytes = Buffer.from(tipo, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tipoBytes, dados])), 0);
  return Buffer.concat([comprimento, tipoBytes, dados, crc]);
}

/** Pixels RGBA do badge: círculo verde com borda suave e o rótulo centralizado em branco. */
function desenharBadge(rotulo: string): Buffer {
  const pixels = Buffer.alloc(TAMANHO_ICONE * TAMANHO_ICONE * 4);
  const centro = TAMANHO_ICONE / 2;
  for (let y = 0; y < TAMANHO_ICONE; y++) {
    for (let x = 0; x < TAMANHO_ICONE; x++) {
      const distancia = Math.hypot(x + 0.5 - centro, y + 0.5 - centro);
      const cobertura = Math.min(1, Math.max(0, RAIO_ICONE + 0.5 - distancia));
      if (cobertura > 0) {
        const posicao = (y * TAMANHO_ICONE + x) * 4;
        pixels[posicao] = COR_ICONE[0];
        pixels[posicao + 1] = COR_ICONE[1];
        pixels[posicao + 2] = COR_ICONE[2];
        pixels[posicao + 3] = Math.round(cobertura * 255);
      }
    }
  }

  const caracteres = [...rotulo];
  // Um ou dois caracteres ficam com escala 3 (legível); três caracteres, com escala 2 (cabem no ícone).
  const escala = caracteres.length <= 2 ? 3 : 2;
  const largura = caracteres.length * 4 * escala - escala;
  const altura = 5 * escala;
  const origemX = Math.floor((TAMANHO_ICONE - largura) / 2);
  const origemY = Math.floor((TAMANHO_ICONE - altura) / 2);
  caracteres.forEach((caractere, indice) => {
    const glifo = FONTE_DIGITOS[caractere];
    if (glifo === undefined) {
      return;
    }
    glifo.forEach((linha, linhaIndice) => {
      [...linha].forEach((celula, colunaIndice) => {
        if (celula !== '#') {
          return;
        }
        for (let dy = 0; dy < escala; dy++) {
          for (let dx = 0; dx < escala; dx++) {
            const x = origemX + indice * 4 * escala + colunaIndice * escala + dx;
            const y = origemY + linhaIndice * escala + dy;
            const posicao = (y * TAMANHO_ICONE + x) * 4;
            pixels.fill(255, posicao, posicao + 4);
          }
        }
      });
    });
  });
  return pixels;
}

/**
 * PNG 32x32 do badge da barra de tarefas (Windows): círculo verde com o número, ou "99+" acima de 99.
 * Feito sem bibliotecas de imagem: a fonte é um mapa de bits 3x5 e a compactação vem do zlib do Node.
 */
export function gerarPngDoNumero(numero: number): Buffer {
  const pixels = desenharBadge(rotuloDoBadge(numero));
  const larguraLinha = 1 + TAMANHO_ICONE * 4;
  const bruto = Buffer.alloc(larguraLinha * TAMANHO_ICONE);
  for (let y = 0; y < TAMANHO_ICONE; y++) {
    // Byte de filtro 0 (nenhum) no começo de cada linha; os pixels seguem em RGBA.
    pixels.copy(bruto, y * larguraLinha + 1, y * TAMANHO_ICONE * 4, (y + 1) * TAMANHO_ICONE * 4);
  }
  const cabecalho = Buffer.alloc(13);
  cabecalho.writeUInt32BE(TAMANHO_ICONE, 0);
  cabecalho.writeUInt32BE(TAMANHO_ICONE, 4);
  cabecalho[8] = 8; // 8 bits por canal
  cabecalho[9] = 6; // RGBA
  return Buffer.concat([
    ASSINATURA_PNG,
    criarBloco('IHDR', cabecalho),
    criarBloco('IDAT', deflateSync(bruto)),
    criarBloco('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- Serviço ----------

/** Dependências do serviço. Painel, notificação e ícone entram aqui, para o serviço não depender do Electron. */
export interface DependenciasNaoLidas {
  /** Recebe o estado quando ele muda, com debounce de 300 ms (painel, badge e ícone da barra de tarefas). */
  publicar(estado: EstadoNaoLidas): void;
  /** Conta com a conversa aberta na tela, ou null. A conta aberta nunca notifica. */
  contaAtivaId(): ContaId | null;
  /** Contas com a notificação desligada. Se a leitura falhar, nenhuma conta fica desligada. */
  notificacoesDesligadas(): ContaId[];
  /** Mostra a notificação nativa de uma conta. Quem chama trata o clique. */
  notificar(contaId: ContaId): void;
  /** Relógio em milissegundos. Padrão: Date.now. */
  agora?(): number;
  /** Agenda uma tarefa e devolve a função que a cancela. Padrão: setTimeout. */
  agendar?(tarefa: () => void, ms: number): () => void;
  /** Carência, em milissegundos, depois de abrir uma conta. Padrão: 20 segundos. */
  carenciaMs?: number;
}

export interface ServicoNaoLidas {
  /** Estado atual, na hora (sem debounce). */
  obter(): EstadoNaoLidas;
  /** Conta aberta: passa a ser acompanhada, com contagem zero. */
  acompanharConta(contaId: ContaId): void;
  /** Lista atual de contas: quem saiu da lista deixa de contar no total. */
  sincronizarContas(contaIds: ContaId[]): void;
  /**
   * Título da página da conta (page-title-updated). Conta desconhecida é ignorada. O leitor diz quantas não lidas o título
   * traz; sem leitor, vale o formato do WhatsApp ("(N) WhatsApp").
   */
  registrarTitulo(contaId: ContaId, titulo: string, leitor?: (titulo: string) => number): void;
  /** Quantidade lida pela página do WhatsApp (canal whatsapp:nao-lidas). Valor inválido é ignorado. */
  registrarContagemDaPagina(contaId: ContaId, quantidade: number): void;
}

interface RegistroDeConta {
  /** Momento em que a conta passou a ser acompanhada. Marca o início da carência. */
  desdeMs: number;
  doTitulo: number;
  daPagina: number;
}

function agendarComTimeout(tarefa: () => void, ms: number): () => void {
  const temporizador = setTimeout(tarefa, ms);
  return () => clearTimeout(temporizador);
}

function motivoDoErro(erro: unknown): string {
  return erro instanceof Error ? erro.name : 'desconhecido';
}

function estadosIguais(a: EstadoNaoLidas, b: EstadoNaoLidas): boolean {
  if (a.total !== b.total) {
    return false;
  }
  const contas = Object.keys(a.porConta);
  if (contas.length !== Object.keys(b.porConta).length) {
    return false;
  }
  return contas.every((contaId) => a.porConta[contaId] === b.porConta[contaId]);
}

export function criarServicoNaoLidas(dependencias: DependenciasNaoLidas): ServicoNaoLidas {
  const agora = dependencias.agora ?? (() => Date.now());
  const agendar = dependencias.agendar ?? agendarComTimeout;
  const carenciaMs = dependencias.carenciaMs ?? CARENCIA_INICIAL_MS;
  const contas = new Map<ContaId, RegistroDeConta>();
  let publicado: EstadoNaoLidas = { porConta: {}, total: 0 };
  let cancelarPublicacao: (() => void) | null = null;

  function obter(): EstadoNaoLidas {
    const porConta: Record<ContaId, number> = {};
    for (const [contaId, registro] of contas) {
      porConta[contaId] = combinarContagem(registro.doTitulo, registro.daPagina);
    }
    return { porConta, total: totalDasContas(porConta) };
  }

  function lerNotificacoesDesligadas(): ContaId[] {
    try {
      return dependencias.notificacoesDesligadas();
    } catch {
      // Preferências indisponíveis: notifica todas as contas. Perder um aviso é pior do que avisar a mais.
      return [];
    }
  }

  function decidirNotificacoes(anterior: EstadoNaoLidas, atual: EstadoNaoLidas): void {
    const momento = agora();
    const ativa = dependencias.contaAtivaId();
    const desligadas = lerNotificacoesDesligadas();
    for (const [contaId, contagem] of Object.entries(atual.porConta)) {
      const registro = contas.get(contaId);
      if (registro === undefined || momento - registro.desdeMs < carenciaMs) {
        continue;
      }
      const notificar = decidirNotificacao({
        anterior: anterior.porConta[contaId] ?? 0,
        atual: contagem,
        contaAtiva: contaId === ativa,
        notificacoesDesligadas: desligadas.includes(contaId),
      });
      if (notificar) {
        dependencias.notificar(contaId);
      }
    }
  }

  function descarregar(): void {
    const atual = obter();
    if (estadosIguais(publicado, atual)) {
      return;
    }
    const anterior = publicado;
    publicado = atual;
    dependencias.publicar(atual);
    decidirNotificacoes(anterior, atual);
  }

  /** Debounce: cada mudança reinicia a espera, e o estado sai 300 ms depois da última. */
  function agendarPublicacao(): void {
    cancelarPublicacao?.();
    cancelarPublicacao = agendar(() => {
      cancelarPublicacao = null;
      try {
        descarregar();
      } catch (erro) {
        console.error('Não consegui atualizar o contador de não lidas.', motivoDoErro(erro));
      }
    }, INTERVALO_PUBLICACAO_MS);
  }

  function novaConta(): RegistroDeConta {
    return { desdeMs: agora(), doTitulo: 0, daPagina: 0 };
  }

  return {
    obter,
    acompanharConta(contaId) {
      if (contas.has(contaId)) {
        return;
      }
      contas.set(contaId, novaConta());
      agendarPublicacao();
    },
    sincronizarContas(contaIds) {
      const atuais = new Set(contaIds);
      let mudou = false;
      for (const contaId of [...contas.keys()]) {
        if (!atuais.has(contaId)) {
          contas.delete(contaId);
          mudou = true;
        }
      }
      for (const contaId of atuais) {
        if (!contas.has(contaId)) {
          contas.set(contaId, novaConta());
          mudou = true;
        }
      }
      if (mudou) {
        agendarPublicacao();
      }
    },
    registrarTitulo(contaId, titulo, leitor = lerContagemDoTitulo) {
      const registro = contas.get(contaId);
      if (registro === undefined) {
        return;
      }
      const novo = leitor(titulo);
      if (novo === registro.doTitulo) {
        return;
      }
      registro.doTitulo = novo;
      agendarPublicacao();
    },
    registrarContagemDaPagina(contaId, quantidade) {
      const registro = contas.get(contaId);
      if (registro === undefined || !contagemValida(quantidade) || quantidade === registro.daPagina) {
        return;
      }
      registro.daPagina = quantidade;
      agendarPublicacao();
    },
  };
}
