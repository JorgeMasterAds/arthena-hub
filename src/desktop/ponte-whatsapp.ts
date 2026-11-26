import { ipcMain } from 'electron';
import { CANAIS } from '../core/canais';
import { plataformaDaConta } from '../core/contas';
import { ErroApp } from '../core/erros';
import type { ContaId, MensagemConversa, RespostaPonteWhatsApp } from '../core/tipos';
import { digitosDoTelefone, lidValido } from '../core/crm';
import { campo, lerResposta, limitarMensagens, normalizarTituloContato } from '../core/whatsapp';
import { definirContato, estadoPainel, listarContas, nomeDaConta } from './estado';
import type { Janelas } from './janelas';

/** Tempo máximo para a página do WhatsApp responder a um pedido. */
const TEMPO_LIMITE_RESPOSTA_MS = 8000;

const MENSAGEM_SEM_RESPOSTA = 'A página do WhatsApp não respondeu. Confira se a conta está aberta e tente de novo.';

export interface PonteWhatsApp {
  pedirMensagens(contaId: ContaId, limite: number): Promise<MensagemConversa[]>;
  pedirContato(contaId: ContaId): Promise<string | null>;
  /**
   * Telefone do contato com a conversa aberta, só com dígitos (null se não houver número visível), se há conversa aberta
   * e o nome do contato como aparece na conversa. É a mesma leitura que o CRM usa para achar o lead.
   */
  pedirTelefone(contaId: ContaId): Promise<{ telefone: string | null; conversaAberta: boolean; contato: string | null; lid?: string | null; grupo?: boolean }>;
  inserirTexto(contaId: ContaId, texto: string): Promise<void>;
  enviarAudioGravado?(contaId: ContaId, base64: string, mime: string, enviarDireto: boolean): Promise<void>;
}

interface PedidoPendente {
  contaId: ContaId;
  cancelarTimer: () => void;
  resolver: (resposta: RespostaPonteWhatsApp) => void;
  rejeitar: (erro: Error) => void;
}

/** Código do erro para o console. A mensagem fica de fora: pode conter trechos de conversa. */
function codigoDoErro(erro: unknown): string {
  if (erro instanceof ErroApp) {
    return erro.codigo;
  }
  return erro instanceof Error ? erro.name : 'desconhecido';
}

/**
 * Liga o processo principal às páginas do WhatsApp. Mensagens e contato chegam por evento;
 * leitura de mensagens, contato e inserção de texto são pedidos com resposta.
 */
export function registrarPonteWhatsApp(opcoes: {
  obterJanelas: () => Janelas;
  aoCapturarAudio: (entrada: { contaId: ContaId; contato: string | null; mime: string; base64: string }) => Promise<void>;
}): PonteWhatsApp {
  const pendentes = new Map<string, PedidoPendente>();

  function contatoDaConta(contaId: ContaId): string | null {
    return estadoPainel().contatoPorConta[contaId] ?? null;
  }

  async function capturarAudio(webContentsId: number, dados: unknown): Promise<void> {
    const contaId = opcoes.obterJanelas().contaDaVista(webContentsId);
    if (contaId === null || nomeDaConta(contaId) === null) {
      return;
    }
    const mime = campo(dados, 'mime');
    const base64 = campo(dados, 'base64');
    if (typeof mime !== 'string' || !mime.startsWith('audio/')) {
      return;
    }
    if (typeof base64 !== 'string' || base64 === '') {
      return;
    }
    const contatoInformado = campo(dados, 'contato');
    const contato =
      normalizarTituloContato(typeof contatoInformado === 'string' ? contatoInformado : null) ??
      contatoDaConta(contaId);
    try {
      await opcoes.aoCapturarAudio({ contaId, contato, mime, base64 });
    } catch (erro) {
      console.error('Não consegui registrar o áudio capturado.', codigoDoErro(erro));
    }
  }

  ipcMain.on(CANAIS.whatsapp.contato, (evento, dados: unknown) => {
    const contaId = opcoes.obterJanelas().contaDaVista(evento.sender.id);
    if (contaId === null) {
      return;
    }
    const contato = campo(dados, 'contato');
    definirContato(contaId, normalizarTituloContato(typeof contato === 'string' ? contato : null));
  });

  ipcMain.on(CANAIS.whatsapp.audio, (evento, dados: unknown) => {
    void capturarAudio(evento.sender.id, dados);
  });

  ipcMain.on(CANAIS.whatsapp.resposta, (evento, dados: unknown) => {
    const requisicaoId = campo(dados, 'requisicaoId');
    if (typeof requisicaoId !== 'string') {
      return;
    }
    const pendente = pendentes.get(requisicaoId);
    if (pendente === undefined) {
      return;
    }
    // Só aceita resposta vinda da vista da mesma conta que recebeu o pedido.
    if (opcoes.obterJanelas().contaDaVista(evento.sender.id) !== pendente.contaId) {
      return;
    }
    pendentes.delete(requisicaoId);
    pendente.cancelarTimer();
    const resposta = lerResposta(dados);
    if (resposta === null) {
      pendente.rejeitar(new ErroApp(MENSAGEM_SEM_RESPOSTA, 'SEM_RESPOSTA_WHATSAPP'));
      return;
    }
    pendente.resolver(resposta);
  });

  function enviarPedido(
    contaId: ContaId,
    canal: string,
    corpo: Record<string, unknown>,
    prazoMs = TEMPO_LIMITE_RESPOSTA_MS
  ): Promise<RespostaPonteWhatsApp> {
    // A ponte só existe na página do WhatsApp: pedido para outra plataforma falha na hora, sem esperar a resposta.
    const conta = listarContas().find((item) => item.id === contaId);
    if (conta !== undefined && plataformaDaConta(conta) !== 'whatsapp') {
      return Promise.reject(new ErroApp('Este recurso só existe nas contas do WhatsApp.', 'CONTA_NAO_WHATSAPP'));
    }
    const vista = opcoes.obterJanelas().vistaDaConta(contaId);
    if (vista === null || vista.webContents.isDestroyed()) {
      return Promise.reject(new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA'));
    }
    const requisicaoId = globalThis.crypto.randomUUID();
    return new Promise<RespostaPonteWhatsApp>((resolver, rejeitar) => {
      const timer = setTimeout(() => {
        pendentes.delete(requisicaoId);
        rejeitar(new ErroApp(MENSAGEM_SEM_RESPOSTA, 'SEM_RESPOSTA_WHATSAPP'));
      }, prazoMs);
      pendentes.set(requisicaoId, {
        contaId,
        cancelarTimer: () => clearTimeout(timer),
        resolver,
        rejeitar,
      });
      try {
        vista.webContents.send(canal, { requisicaoId, ...corpo });
      } catch {
        clearTimeout(timer);
        pendentes.delete(requisicaoId);
        rejeitar(new ErroApp(MENSAGEM_SEM_RESPOSTA, 'SEM_RESPOSTA_WHATSAPP'));
      }
    });
  }

  return {
    async pedirMensagens(contaId, limite) {
      const resposta = await enviarPedido(contaId, CANAIS.whatsapp.pedirMensagens, { limite });
      if (!resposta.ok) {
        throw new ErroApp(resposta.erro ?? 'Não consegui ler as mensagens desta conversa.', 'LEITURA_FALHOU');
      }
      return limitarMensagens(resposta.mensagens ?? [], limite);
    },
    async pedirContato(contaId) {
      const resposta = await enviarPedido(contaId, CANAIS.whatsapp.pedirContato, {});
      return normalizarTituloContato(resposta.contato ?? null);
    },
    async pedirTelefone(contaId) {
      const resposta = await enviarPedido(contaId, CANAIS.whatsapp.pedirTelefone, {});
      if (!resposta.ok) {
        throw new ErroApp(resposta.erro ?? 'Não consegui ler o telefone deste contato.', 'LEITURA_FALHOU');
      }
      // A página deve mandar só dígitos. A conferência aqui garante que nenhum texto de conversa passe adiante.
      const digitos = digitosDoTelefone(resposta.telefone);
      // O @lid (id sem número) só vale no formato "<número>@lid". Grupo não usa o CRM.
      const lid = lidValido(resposta.lid);
      return {
        telefone: digitos.length >= 8 ? digitos : null,
        conversaAberta: typeof resposta.contato === 'string' && resposta.contato !== '',
        contato: normalizarTituloContato(resposta.contato),
        lid,
        grupo: resposta.grupo === true,
      };
    },
    async inserirTexto(contaId, texto) {
      const resposta = await enviarPedido(contaId, CANAIS.whatsapp.inserirTexto, { texto });
      if (!resposta.ok) {
        throw new ErroApp(resposta.erro ?? 'Não consegui inserir o texto.', 'SEM_CAIXA_DE_TEXTO');
      }
    },
    async enviarAudioGravado(contaId, base64, mime, enviarDireto) {
      const resposta = await enviarPedido(
        contaId,
        CANAIS.whatsapp.enviarAudioGravado,
        { base64, mime, enviarDireto },
        180_000
      );
      if (!resposta.ok) {
        throw new ErroApp(resposta.erro ?? 'Não consegui gravar o áudio na conversa.', 'AUDIO_GRAVADO_FALHOU');
      }
    },
  };
}
