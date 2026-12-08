/**
 * Publicar no Instagram Web: abre a conta em Modo celular na tela de criar, copia a legenda e, quando o Instagram
 * mostra o campo de arquivo, preenche esse campo com os arquivos escolhidos (DOM.setFileInputFiles, pelo depurador que
 * o Modo celular já liga na aba). Se não der, copia o endereço do arquivo e avisa. Nunca clica em Compartilhar nem em
 * Publicar: essa parte é sempre do usuário.
 */
import type { WebContents } from 'electron';
import { ErroApp } from '../../core/erros';
import type { ContaId } from '../../core/tipos';
import { ENDERECO_DE_CRIACAO, escolherEntradaDeArquivo, type EntradaDeArquivo } from '../nucleo/publicacao';
import type { PedidoFluxo } from '../nucleo/publicacao-servico';
import type { ProgressoPublicacao, TipoPublicacao } from '../nucleo/tipos';

/** Intervalo entre as buscas do campo de arquivo. */
export const INTERVALO_BUSCA_CAMPO_MS = 1000;
/** Tempo que o fluxo espera o campo aparecer (a pessoa pode demorar a tocar em "+"). */
export const ESPERA_MAXIMA_CAMPO_MS = 180_000;

/** Lista os campos de arquivo da página (só leitura): o endereço que aceita e se aceita vários. */
const EXPRESSAO_LISTAR_CAMPOS =
  "Array.from(document.querySelectorAll('input[type=\"file\"]'), (campo) => ({ accept: campo.accept || '', multiple: campo.multiple === true }))";

const MENSAGEM_ABERTURA: Record<TipoPublicacao, string> = {
  post: 'Abri a tela de criar do Instagram em Modo celular. A legenda já está copiada. Os arquivos entram quando o Instagram abrir a escolha de arquivo.',
  reel: 'Abri a tela de criar do Instagram em Modo celular. A legenda já está copiada. O vídeo entra quando o Instagram abrir a escolha de arquivo.',
  story: 'Abri o Instagram em Modo celular. Toque em + ou em Seu story e escolha a galeria: o arquivo entra sozinho. A legenda já está copiada.',
};

/**
 * Aviso de abertura. Sem legenda nada é copiado: o aviso não pode dizer que a legenda está copiada, senão a pessoa cola
 * no Instagram o texto antigo que estava na área de transferência.
 */
export function mensagemDeAbertura(tipo: TipoPublicacao, temLegenda: boolean): string {
  const mensagem = MENSAGEM_ABERTURA[tipo];
  return temLegenda ? mensagem : mensagem.replace('A legenda já está copiada.', 'Sem legenda: nada foi copiado.');
}

const MENSAGEM_PRONTOS =
  'Arquivos prontos no Instagram. Confira a legenda e os arquivos e clique em Compartilhar. O app não publica sozinho.';
const MENSAGEM_ABA_FECHADA = 'A aba do Instagram foi fechada antes de o arquivo entrar. Use Abrir no Instagram de novo.';

function mensagemDeCopia(quantidade: number, motivo: string): string {
  const alvo = quantidade > 1 ? 'do primeiro arquivo' : 'do arquivo';
  return `${motivo} Copiei o endereço ${alvo}: na janela de escolher arquivo do Instagram, cole com Ctrl+V.`;
}

/** Valor do resultado de um Runtime.evaluate com returnByValue (ou undefined quando o trecho falhou). */
function valorDoResultado(resposta: unknown): unknown {
  if (typeof resposta !== 'object' || resposta === null) return undefined;
  const resultado = (resposta as { result?: unknown }).result;
  if (typeof resultado !== 'object' || resultado === null) return undefined;
  return (resultado as { value?: unknown }).value;
}

/** Id do objeto do DOM devolvido por um Runtime.evaluate sem returnByValue. Nulo quando não veio. */
function idDoObjeto(resposta: unknown): string | null {
  if (typeof resposta !== 'object' || resposta === null) return null;
  const resultado = (resposta as { result?: unknown }).result;
  if (typeof resultado !== 'object' || resultado === null) return null;
  const id = (resultado as { objectId?: unknown }).objectId;
  return typeof id === 'string' ? id : null;
}

function lerEntradas(valor: unknown): EntradaDeArquivo[] {
  if (!Array.isArray(valor)) return [];
  return valor.flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null) return [];
    const { accept, multiple } = item as { accept?: unknown; multiple?: unknown };
    return [{ accept: typeof accept === 'string' ? accept : '', multiple: multiple === true }];
  });
}

/** Dependências do fluxo. A janela e a área de transferência entram de fora (o Electron não roda nos testes). */
export interface DepsFluxoPublicacao {
  /** Abre uma aba em Modo celular na conta e devolve a página dela. Nulo quando não abre (limite de abas, conta fora do Instagram). */
  abrirAba(contaId: ContaId, endereco: string): WebContents | null;
  copiarTexto(texto: string): void;
  /** Manda o andamento para a tela. */
  emitir(progresso: ProgressoPublicacao): void;
  /** Relógio em milissegundos. Padrão: a hora do sistema. */
  agora?(): number;
  /** Intervalo entre as buscas. Padrão: INTERVALO_BUSCA_CAMPO_MS (os testes usam valores menores). */
  intervaloBuscaMs?: number;
  /** Espera máxima pelo campo. Padrão: ESPERA_MAXIMA_CAMPO_MS. */
  esperaMaximaMs?: number;
}

export interface FluxoPublicacao {
  /**
   * Abre a aba, copia a legenda e começa a procurar o campo de arquivo. Devolve quando a aba abriu. Lança ErroApp sem
   * aba. Cada preparo tem a sua busca: um preparo novo não para a busca de outra publicação, nem da mesma conta.
   */
  preparar(pedido: PedidoFluxo): Promise<void>;
}

interface BuscaEmAndamento {
  parar(): void;
}

/** Fluxo de publicação: uma busca por publicação preparada (cada uma tem a sua aba). */
export function criarFluxoPublicacao(deps: DepsFluxoPublicacao): FluxoPublicacao {
  const agora = deps.agora ?? (() => Date.now());
  const intervalo = deps.intervaloBuscaMs ?? INTERVALO_BUSCA_CAMPO_MS;
  const esperaMaxima = deps.esperaMaximaMs ?? ESPERA_MAXIMA_CAMPO_MS;
  const buscas = new Map<string, BuscaEmAndamento>();

  /** Procura os campos de arquivo da página e preenche o certo. Erro do depurador na busca lança (tenta de novo). */
  async function tentarPreencher(conteudo: WebContents, pedido: PedidoFluxo): Promise<'preenchido' | 'nao-achou' | 'falhou'> {
    const depurador = conteudo.debugger;
    if (!depurador.isAttached()) depurador.attach('1.3');
    const listagem: unknown = await depurador.sendCommand('Runtime.evaluate', {
      expression: EXPRESSAO_LISTAR_CAMPOS,
      returnByValue: true,
    });
    const indice = escolherEntradaDeArquivo(lerEntradas(valorDoResultado(listagem)), pedido.tipo, pedido.caminhos.length);
    if (indice < 0) return 'nao-achou';
    const referencia: unknown = await depurador.sendCommand('Runtime.evaluate', {
      expression: `document.querySelectorAll('input[type="file"]')[${indice}]`,
      returnByValue: false,
    });
    const objectId = idDoObjeto(referencia);
    if (objectId === null) return 'nao-achou';
    try {
      await depurador.sendCommand('DOM.enable');
      await depurador.sendCommand('DOM.setFileInputFiles', { files: pedido.caminhos, objectId });
      return 'preenchido';
    } catch {
      return 'falhou';
    } finally {
      depurador.sendCommand('Runtime.releaseObject', { objectId }).catch(() => undefined);
    }
  }

  function buscarCampo(conteudo: WebContents, pedido: PedidoFluxo): void {
    const inicio = agora();
    let parado = false;
    let temporizador: ReturnType<typeof setTimeout> | null = null;
    const encerrar = (): void => {
      parado = true;
      if (temporizador !== null) clearTimeout(temporizador);
      if (buscas.get(pedido.registroId) === busca) buscas.delete(pedido.registroId);
    };
    const busca: BuscaEmAndamento = { parar: encerrar };
    buscas.set(pedido.registroId, busca);

    const avisar = (etapa: ProgressoPublicacao['etapa'], mensagem: string): void => {
      try {
        deps.emitir({ contaId: pedido.contaId, registroId: pedido.registroId, etapa, mensagem });
      } catch {
        // A janela pode ter fechado: o andamento é só um aviso, não pode derrubar o processo.
      }
    };

    const passo = async (): Promise<void> => {
      if (parado) return;
      if (conteudo.isDestroyed()) {
        encerrar();
        avisar('falhou', MENSAGEM_ABA_FECHADA);
        return;
      }
      let resultado: 'preenchido' | 'nao-achou' | 'falhou';
      try {
        resultado = await tentarPreencher(conteudo, pedido);
      } catch {
        // Página ainda carregando ou depurador ocupado: a próxima volta tenta de novo.
        resultado = 'nao-achou';
      }
      if (parado) return;
      if (resultado === 'preenchido') {
        encerrar();
        avisar('arquivos-prontos', MENSAGEM_PRONTOS);
        return;
      }
      const esgotou = agora() - inicio >= esperaMaxima;
      if (resultado === 'falhou' || esgotou) {
        encerrar();
        // Sem o campo, o endereço do arquivo vai para a área de transferência, como combinado.
        let copiou = true;
        try {
          deps.copiarTexto(pedido.caminhos[0]);
        } catch {
          copiou = false;
        }
        const textoDoAviso = mensagemDeCopia(
          pedido.caminhos.length,
          resultado === 'falhou'
            ? 'Não consegui preencher o arquivo sozinho.'
            : 'Não achei a escolha de arquivo a tempo. Confira se a conta está logada e se a tela de criar abriu.',
        );
        avisar(
          resultado === 'falhou' ? 'falhou' : 'sem-campo',
          copiou ? textoDoAviso : `${textoDoAviso} Também não consegui copiar o endereço do arquivo: copie-o à mão.`,
        );
        return;
      }
      temporizador = setTimeout(rodar, intervalo);
    };
    // Cada volta tem captura: erro fora do esperado vira aviso na tela, não promessa solta.
    const rodar = (): void => {
      passo().catch(() => {
        encerrar();
        avisar('falhou', 'Não consegui acompanhar o preparo do arquivo. Tente de novo.');
      });
    };

    rodar();
  }

  return {
    async preparar(pedido) {
      const conteudo = deps.abrirAba(pedido.contaId, ENDERECO_DE_CRIACAO[pedido.tipo]);
      if (conteudo === null) {
        throw new ErroApp('Não consegui abrir uma aba do Instagram. Feche uma aba e tente de novo.', 'LIMITE_ABAS');
      }
      const temLegenda = pedido.legenda.trim() !== '';
      if (temLegenda) deps.copiarTexto(pedido.legenda);
      deps.emitir({
        contaId: pedido.contaId,
        registroId: pedido.registroId,
        etapa: 'procurando',
        mensagem: mensagemDeAbertura(pedido.tipo, temLegenda),
      });
      buscarCampo(conteudo, pedido);
    },
  };
}
