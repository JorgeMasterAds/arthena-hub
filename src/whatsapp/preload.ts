import { ipcRenderer } from 'electron';
import { CANAIS_WHATSAPP } from './canais-locais';
import type { RespostaPonteWhatsApp } from '../core/tipos';
import { enviarTemplateComoAudioGravado } from './audio-gravado';
import { agendarVerificacaoFotoPerfil, iniciarFotoPerfil } from './foto-perfil';
import { iniciarInjecao } from './injecao/orquestrador';
import { inserirTextoNaCaixa, MOTIVOS_DE_INSERCAO, type ResultadoInsercao } from './insercao';
import {
  lerIdentificadoresComEspera,
  lerIdentificadoresDaConversa,
  lerMensagens,
  lerTelefoneContato,
  lerTituloContato,
} from './leitura';
import { SELETORES } from './seletores';
import { iniciarGestosDoMouse } from './gestos-mouse';
import { iniciarModoPrivacidade } from './privacidade';
import { iniciarBarraDeRespostas } from './respostas-barra';
import { iniciarCopiaDeMidia } from './copia-midia';
import { iniciarSemResposta } from './sem-resposta';

/**
 * Ponte entre a página do WhatsApp Web e o processo principal.
 *
 * Nada é exposto à página: não há contextBridge, e nenhum dado fica em variáveis globais da página.
 * Regra do produto: a ponte só lê a tela (contato, mensagens e foto do próprio número) e insere texto na
 * caixa. Nunca envia mensagem: não dispara teclas, não clica em botões de envio e não envia formulários.
 * O único clique feito pela página é o de
 * abrir uma conversa na lista, a pedido de um lembrete ou do menu de botão direito.
 */

/**
 * Intervalo de agrupamento das mudanças da página antes de reler o contato, em milissegundos.
 * A primeira mudança agenda a leitura; as seguintes, dentro do intervalo, não agendam outra.
 * Assim a leitura acontece a cada intervalo mesmo com a página mudando o tempo todo.
 */
const INTERVALO_LEITURA_CONTATO_MS = 250;

const FALHA_LEITURA_CONTATO = 'Não consegui ler o contato desta conversa.';
const FALHA_LEITURA_MENSAGENS = 'Não consegui ler as mensagens desta conversa.';
const FALHA_INSERCAO = 'Não consegui colocar o texto na caixa. Copie a resposta e cole manualmente.';
const FALHA_LEITURA_TELEFONE = 'Não consegui ler o telefone deste contato.';

let contatoAtual: string | null = null;
let leituraAgendada = false;

iniciarInjecao();
iniciarFotoPerfil();
iniciarGestosDoMouse();
iniciarModoPrivacidade();
iniciarBarraDeRespostas();
iniciarCopiaDeMidia();
iniciarSemResposta();

/** Lê o contato aberto e avisa o processo principal só quando ele mudou. */
function sincronizarContato(): void {
  try {
    const contato = lerTituloContato();
    if (contato === contatoAtual) {
      return;
    }
    contatoAtual = contato;
    ipcRenderer.send(CANAIS_WHATSAPP.contato, { contato });
  } catch {
    // Leitura falhou desta vez. A próxima mudança da página tenta de novo.
  }
}

/** Agenda uma leitura do contato, se ainda não houver uma agendada. */
function agendarLeituraContato(): void {
  if (leituraAgendada) {
    return;
  }
  leituraAgendada = true;
  setTimeout(() => {
    leituraAgendada = false;
    sincronizarContato();
  }, INTERVALO_LEITURA_CONTATO_MS);
}

document.addEventListener('DOMContentLoaded', sincronizarContato);
window.addEventListener('load', sincronizarContato);

/** Cada mudança da página agenda a leitura do contato e a verificação da foto do próprio número. */
function aoMudarPagina(): void {
  agendarLeituraContato();
  agendarVerificacaoFotoPerfil();
}

/**
 * Observa mudanças da página para acompanhar o contato aberto e a foto do próprio número.
 * O preload roda antes de a página existir: sem <body> ou <html> o observador não pode ser criado,
 * então espera o documento ficar pronto. Um erro aqui aborta o preload inteiro e derruba a ponte.
 */
function observarMudancas(): void {
  const raiz = document.body ?? document.documentElement;
  if (raiz === null) {
    document.addEventListener('DOMContentLoaded', observarMudancas, { once: true });
    return;
  }
  // O atributo title entra no filtro porque o nome do contato pode mudar só nele. O atributo src entra
  // porque a foto do próprio número pode trocar só o endereço da imagem.
  new MutationObserver(aoMudarPagina).observe(raiz, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['title', 'src'],
  });
}
observarMudancas();

ipcRenderer.on(CANAIS_WHATSAPP.pedirContato, (_evento, dados: unknown) => {
  const requisicaoId = lerRequisicaoId(dados);
  if (requisicaoId === null) {
    return;
  }
  try {
    responder({ requisicaoId, ok: true, contato: lerTituloContato() });
  } catch {
    responder({ requisicaoId, ok: false, erro: FALHA_LEITURA_CONTATO });
  }
});

// Telefone do contato aberto. Responde só com dígitos (ou null quando não há número visível); nunca manda texto de conversa.
ipcRenderer.on(CANAIS_WHATSAPP.pedirTelefone, (_evento, dados: unknown) => {
  const requisicaoId = lerRequisicaoId(dados);
  if (requisicaoId === null) {
    return;
  }
  // Logo depois de trocar de conversa, o cabeçalho aparece antes das mensagens: espera elas para ler o número.
  lerIdentificadoresComEspera(
    {
      conversaAberta: () => document.querySelector(SELETORES.cabecalhoConversa) !== null,
      identificadores: lerIdentificadoresDaConversa,
      telefoneDoCabecalho: lerTelefoneContato,
    },
    (ms) => new Promise((resolver) => setTimeout(resolver, ms)),
  )
    .then((identificadores) => {
      // O nome do contato vai junto só para dizer se há conversa aberta. Não é texto de mensagem.
      responder({
        requisicaoId,
        ok: true,
        telefone: identificadores.telefone,
        lid: identificadores.lid,
        grupo: identificadores.grupo,
        contato: lerTituloContato(),
      });
    })
    .catch(() => {
      responder({ requisicaoId, ok: false, erro: FALHA_LEITURA_TELEFONE });
    });
});

ipcRenderer.on(CANAIS_WHATSAPP.pedirMensagens, (_evento, dados: unknown) => {
  const requisicaoId = lerRequisicaoId(dados);
  if (requisicaoId === null) {
    return;
  }
  try {
    responder({ requisicaoId, ok: true, mensagens: lerMensagens(lerLimite(dados)) });
  } catch {
    responder({ requisicaoId, ok: false, erro: FALHA_LEITURA_MENSAGENS });
  }
});

ipcRenderer.on(CANAIS_WHATSAPP.inserirTexto, (_evento, dados: unknown) => {
  const requisicaoId = lerRequisicaoId(dados);
  if (requisicaoId === null) {
    return;
  }
  inserirTextoNaCaixa(lerTexto(dados))
    .catch(
      (): ResultadoInsercao => ({
        ok: false,
        erro: FALHA_INSERCAO,
        metodo: null,
        motivo: MOTIVOS_DE_INSERCAO.erroInesperado,
      })
    )
    .then((resultado) => {
      informarInsercao(resultado);
      responder({ requisicaoId, ok: resultado.ok, erro: resultado.ok ? undefined : resultado.erro });
    });
});

ipcRenderer.on(CANAIS_WHATSAPP.enviarAudioGravado, (_evento, dados: unknown) => {
  const requisicaoId = lerRequisicaoId(dados);
  if (requisicaoId === null) {
    return;
  }
  const base64 = typeof lerCampo(dados, 'base64') === 'string' ? (lerCampo(dados, 'base64') as string) : '';
  const mime = typeof lerCampo(dados, 'mime') === 'string' ? (lerCampo(dados, 'mime') as string) : '';
  const enviarDireto = lerCampo(dados, 'enviarDireto') !== false;

  enviarTemplateComoAudioGravado(base64, mime, enviarDireto)
    .catch(() => ({ ok: false, erro: 'Falha ao enviar o template de áudio.' }))
    .then((resultado) => {
      responder({ requisicaoId, ok: resultado.ok, erro: resultado.ok ? undefined : resultado.erro });
    });
});

/**
 * Diagnóstico do botão Az: método e motivo da inserção. Vai antes da resposta, pelo mesmo canal do botão. O processo
 * principal só usa isso durante a escolha de um item do menu.
 */
function informarInsercao(resultado: ResultadoInsercao): void {
  try {
    ipcRenderer.send(CANAIS_WHATSAPP.abrirRespostas, {
      tipo: 'insercao',
      metodo: resultado.metodo ?? 'nenhum',
      motivo: resultado.ok ? null : resultado.motivo,
    });
  } catch {
    // Canal indisponível: a resposta segue, só sem o método no diagnóstico.
  }
}

/**
 * Envia a resposta ao processo principal.
 * Sem canal disponível não há como avisar; o processo principal trata a falta de resposta por tempo limite.
 */
function responder(resposta: RespostaPonteWhatsApp): void {
  try {
    ipcRenderer.send(CANAIS_WHATSAPP.resposta, resposta);
  } catch {
    // Canal indisponível: nada a fazer aqui.
  }
}

/** Lê um campo de um pedido recebido sem confiar no formato: valor inesperado vira undefined. */
function lerCampo(dados: unknown, campo: string): unknown {
  if (typeof dados !== 'object' || dados === null) {
    return undefined;
  }
  return (dados as Record<string, unknown>)[campo];
}

/** Identificador do pedido. Sem identificador válido o pedido é ignorado, pois não há a quem responder. */
function lerRequisicaoId(dados: unknown): string | null {
  const requisicaoId = lerCampo(dados, 'requisicaoId');
  return typeof requisicaoId === 'string' && requisicaoId !== '' ? requisicaoId : null;
}

/** Limite de mensagens pedido. Valor ausente ou inválido vira NaN, e a leitura usa o padrão. */
function lerLimite(dados: unknown): number {
  const limite = lerCampo(dados, 'limite');
  return typeof limite === 'number' ? limite : Number.NaN;
}

/** Texto a inserir. Valor ausente ou inválido vira texto vazio, e a inserção recusa com aviso. */
function lerTexto(dados: unknown): string {
  const texto = lerCampo(dados, 'texto');
  return typeof texto === 'string' ? texto : '';
}
