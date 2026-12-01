/**
 * Leitura das listas de seguidores e de seguindo pela página da conta (o diálogo que o próprio Instagram abre).
 * Implementa o LeitorDaPagina do serviço: fala com a vista da conta (executeJavaScript) e leva a vista ao perfil.
 * Só leitura. O que a página devolve passa pela validação do núcleo antes de chegar ao serviço.
 */
import type { WebContents } from 'electron';
import { ErroApp } from '../../core/erros';
import { usuarioValido } from '../nucleo/perfil';
import {
  type AvisoDaPagina,
  ESPERA_RODADA_MAX_MS,
  ESPERA_RODADA_MIN_MS,
  type ListaDaPagina,
  lerAberturaDaPagina,
  lerRodadaDaPagina,
  lerTextoDoLink,
  type RodadaDaPagina,
  trechoDoAviso
} from '../nucleo/seguidores';
import type { LeitorDaPagina } from '../nucleo/seguidores-servico';
import type { ContaId } from '../nucleo/tipos';
import { montarScriptDaLeitura } from '../pagina/leitura-seguidores';
import type { EsperaInstagram } from './espera-instagram';
import { contaAtivaId } from './estado';
import { enderecoDoPerfil } from './navegacao';
import { comPrazo, MENSAGEM_REDE, paginaDaContaPronta } from './sessao-instagram';

const MENSAGEM_NAO_LOGADA = 'Esta conta não está logada no Instagram. Entre na conta e tente de novo.';
/** Tempo para o perfil abrir na vista da conta (did-finish-load). */
const PRAZO_PERFIL_MS = 30_000;
/** Tempo para o link da lista aparecer e para o diálogo abrir (cada um). */
const PRAZO_LINK_MS = 10_000;
const PRAZO_DIALOGO_MS = 10_000;
/** Tempo máximo de cada chamada à página. */
const PRAZO_ABRIR_MS = 35_000;
const PRAZO_RODADA_MS = 15_000;
const PRAZO_FECHAR_MS = 5_000;
const PRAZO_TEXTO_MS = 5_000;
/** Roda na página: true quando a aba está com o identificador de celular (USER_AGENT_CELULAR, em nucleo/abas.ts). */
const SCRIPT_MODO_CELULAR = '/iPhone|Mobile/.test(navigator.userAgent)';

/**
 * Leitura da lista pela página da conta. O serviço de seguidores pede as rodadas; aqui se fala com a página.
 * Quando a página mostra um aviso de limite do Instagram, a espera vai para a conta (espera) e o sinal para o diagnóstico.
 */
export function criarLeitorDaPagina(espera: EsperaInstagram): LeitorDaPagina {
  return {
    async irAoPerfil(contaId: ContaId, usuario: string): Promise<() => Promise<void>> {
      const conteudo = await paginaDaContaPronta(contaId);
      if (conteudo === null) throw new ErroApp(MENSAGEM_NAO_LOGADA, 'IG_NAO_LOGADO');
      const perfil = enderecoDoPerfil(usuario);
      if (perfil === null) throw new ErroApp('Nome de usuário inválido.', 'USUARIO_INVALIDO');
      const antes = conteudo.getURL();
      // Já está no perfil: não navega e não precisa voltar.
      if (caminhoDe(antes) === caminhoDe(perfil)) return async () => undefined;

      const voltar = async (): Promise<void> => {
        if (conteudo.isDestroyed()) return;
        await carregarEsperando(conteudo, antes).catch(() => undefined);
      };
      try {
        await carregarEsperando(conteudo, perfil);
      } catch (erro) {
        await voltar();
        throw erro;
      }
      // Sem sessão, o Instagram manda para o login: a leitura não tem o que fazer ali.
      if (conteudo.getURL().includes('/accounts/login')) {
        await voltar();
        throw new ErroApp(MENSAGEM_NAO_LOGADA, 'IG_NAO_LOGADO');
      }
      return voltar;
    },

    async abrirLista(contaId: ContaId, usuario: string, lista: ListaDaPagina): Promise<AvisoDaPagina | null> {
      if (!usuarioValido(usuario)) throw new ErroApp('Nome de usuário inválido.', 'USUARIO_INVALIDO');
      const conteudo = await paginaDaContaPronta(contaId);
      if (conteudo === null) throw new ErroApp(MENSAGEM_NAO_LOGADA, 'IG_NAO_LOGADO');
      const bruto = await executar(
        conteudo,
        montarScriptDaLeitura({
          tipo: 'abrir',
          lista,
          usuario,
          prazoLinkMs: PRAZO_LINK_MS,
          prazoDialogoMs: PRAZO_DIALOGO_MS
        }),
        PRAZO_ABRIR_MS
      );
      const aviso = lerAberturaDaPagina(bruto);
      await anotarAvisoDeLimite(espera, contaId, aviso, bruto);
      return aviso;
    },

    async rodada(contaId: ContaId): Promise<RodadaDaPagina> {
      const conteudo = await paginaDaContaPronta(contaId);
      if (conteudo === null) throw new ErroApp(MENSAGEM_NAO_LOGADA, 'IG_NAO_LOGADO');
      const bruto = await executar(
        conteudo,
        montarScriptDaLeitura({ tipo: 'rodada', esperaMinMs: ESPERA_RODADA_MIN_MS, esperaMaxMs: ESPERA_RODADA_MAX_MS }),
        PRAZO_RODADA_MS
      );
      const rodadaLida = lerRodadaDaPagina(bruto);
      await anotarAvisoDeLimite(espera, contaId, rodadaLida.aviso, bruto);
      return rodadaLida;
    },

    async fecharLista(contaId: ContaId): Promise<void> {
      try {
        const conteudo = await paginaDaContaPronta(contaId);
        if (conteudo !== null) await executar(conteudo, montarScriptDaLeitura({ tipo: 'fechar' }), PRAZO_FECHAR_MS);
      } catch {
        // Melhor esforço: sem diálogo para fechar (conta removida, página fora do Instagram), não há o que fazer.
      }
    },

    /** Texto do link da lista no perfil (só leitura). Sem o link na página, nulo. */
    async textoDoLinkDaLista(contaId: ContaId, usuario: string, lista: ListaDaPagina): Promise<string | null> {
      if (!usuarioValido(usuario)) throw new ErroApp('Nome de usuário inválido.', 'USUARIO_INVALIDO');
      const conteudo = await paginaDaContaPronta(contaId);
      if (conteudo === null) throw new ErroApp(MENSAGEM_NAO_LOGADA, 'IG_NAO_LOGADO');
      const bruto = await executar(conteudo, montarScriptDaLeitura({ tipo: 'texto-do-link', lista, usuario }), PRAZO_TEXTO_MS);
      return lerTextoDoLink(bruto);
    },

    naTela(contaId: ContaId): boolean {
      return contaAtivaId() === contaId;
    },

    async enderecoAtual(contaId: ContaId): Promise<string | null> {
      const conteudo = await paginaDaContaPronta(contaId);
      return conteudo === null ? null : conteudo.getURL();
    },

    /** Modo da aba agora: 'celular' com o identificador de iPhone, senão 'desktop'. Nulo quando a página não está no Instagram. */
    async modoDaPagina(contaId: ContaId): Promise<'desktop' | 'celular' | null> {
      const conteudo = await paginaDaContaPronta(contaId);
      if (conteudo === null) return null;
      const celular = (await executar(conteudo, SCRIPT_MODO_CELULAR, PRAZO_TEXTO_MS)) === true;
      return celular ? 'celular' : 'desktop';
    },

    async adotarLista(contaId: ContaId, usuario: string, lista: ListaDaPagina): Promise<AvisoDaPagina | null> {
      if (!usuarioValido(usuario)) throw new ErroApp('Nome de usuário inválido.', 'USUARIO_INVALIDO');
      const conteudo = await paginaDaContaPronta(contaId);
      if (conteudo === null) throw new ErroApp(MENSAGEM_NAO_LOGADA, 'IG_NAO_LOGADO');
      const bruto = await executar(conteudo, montarScriptDaLeitura({ tipo: 'adotar', lista, usuario }), PRAZO_TEXTO_MS);
      const aviso = lerAberturaDaPagina(bruto);
      await anotarAvisoDeLimite(espera, contaId, aviso, bruto);
      return aviso;
    },

    async soltarLista(contaId: ContaId): Promise<void> {
      try {
        const conteudo = await paginaDaContaPronta(contaId);
        if (conteudo !== null) await executar(conteudo, montarScriptDaLeitura({ tipo: 'soltar' }), PRAZO_FECHAR_MS);
      } catch {
        // Melhor esforço: a página saiu, não há estado para soltar.
      }
    }
  };
}

/**
 * Aviso de limite do próprio Instagram vindo da página: a espera da conta é guardada no disco e o sinal vai para o
 * diagnóstico, com o trecho que bateu. Aviso genérico (carregamento) não passa aqui: não pausa a conta.
 */
async function anotarAvisoDeLimite(
  espera: EsperaInstagram,
  contaId: ContaId,
  aviso: AvisoDaPagina | null,
  bruto: unknown
): Promise<void> {
  if (aviso !== 'espera') return;
  await espera
    .registrarSinal(contaId, { origem: 'pagina', trecho: trechoDoAviso(bruto) ?? 'sem trecho' })
    .catch(() => undefined);
}

/** Roda o script na vista com prazo. Falha de página, de tempo ou de rede vira IG_REDE. */
async function executar(conteudo: WebContents, script: string, prazoMs: number): Promise<unknown> {
  try {
    return await comPrazo(conteudo.executeJavaScript(script), prazoMs);
  } catch {
    throw new ErroApp(MENSAGEM_REDE, 'IG_REDE');
  }
}

/** Carrega o endereço na vista e espera o fim do carregamento, com prazo. Vista fechada no meio: rejeita. */
function carregarEsperando(conteudo: WebContents, endereco: string): Promise<void> {
  return new Promise<void>((resolver, rejeitar) => {
    if (conteudo.isDestroyed()) {
      rejeitar(new ErroApp(MENSAGEM_REDE, 'IG_REDE'));
      return;
    }
    const limpar = (): void => {
      clearTimeout(prazo);
      conteudo.removeListener('did-finish-load', aoTerminar);
      conteudo.removeListener('destroyed', aoFechar);
    };
    const aoTerminar = (): void => {
      limpar();
      resolver();
    };
    const aoFechar = (): void => {
      limpar();
      rejeitar(new ErroApp(MENSAGEM_REDE, 'IG_REDE'));
    };
    const prazo = setTimeout(() => {
      limpar();
      rejeitar(new ErroApp('O Instagram demorou para abrir o perfil. Tente de novo.', 'IG_REDE'));
    }, PRAZO_PERFIL_MS);
    conteudo.on('did-finish-load', aoTerminar);
    conteudo.once('destroyed', aoFechar);
    // Falha de carregamento sai na hora. ERR_ABORTED é normal quando o Instagram redireciona: aí segue a espera do fim da carga.
    conteudo.loadURL(endereco).catch((erro: unknown) => {
      const texto = erro instanceof Error ? erro.message : String(erro);
      if (texto.includes('ERR_ABORTED')) return;
      limpar();
      rejeitar(new ErroApp(MENSAGEM_REDE, 'IG_REDE'));
    });
  });
}

/** Caminho do endereço, sem barra final e em minúsculas: perfil com perfil. Endereço inválido vira vazio. */
function caminhoDe(endereco: string): string {
  try {
    return new URL(endereco).pathname.replace(/\/+$/, '').toLowerCase();
  } catch {
    return '';
  }
}
