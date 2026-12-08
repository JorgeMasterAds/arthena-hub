import { ipcRenderer } from 'electron';
import { lerResultadoDoDownload, type ResultadoDownload } from '../nucleo/player-regras';
import { CANAIS_PAGINA } from './canais-locais';
import { type ConfigPlayer, iniciarPlayer, type OpcoesPlayer } from './player';
import { iniciarVelocidadeAudio } from './velocidade-audio';
import { iniciarAjusteNotificacoes } from './notificacoes';
import { iniciarGestosDoMouse } from './gestos-mouse';
import { definirAvancarReelsSozinho, iniciarControlesReels } from './reels-controle';
import { iniciarDockMensagens } from './dock-mensagens';
import { iniciarMelhoriasPesquisa } from './pesquisa';
import { iniciarRespostasDoDirect } from './direct-respostas';
import { iniciarPrivacidadeDoDirect } from './privacidade-direct';
import { definirModoFoco, iniciarModoFoco } from './modo-foco';

interface ConfigPaginaInsta extends ConfigPlayer {
  modoFoco: boolean;
}

/**
 * Ponte entre a página do Instagram Web e o processo principal.
 *
 * Nada é exposto à página: não há contextBridge, e nenhum dado fica em variáveis globais da página.
 * Regra do produto: a página só ganha controles de vídeo (velocidade, tela pequena, linha do tempo), a velocidade
 * do áudio do direct, o botão Baixar e a lista de respostas prontas na caixa do direct (insere o texto, nunca envia).
 * Nada aqui segue, curte, comenta ou envia mensagem.
 */

const CONFIG_PADRAO: ConfigPaginaInsta = {
  velocidadePadrao: 1,
  somLigadoPadrao: false,
  avancarReelsSozinho: false,
  modoFoco: false,
};

/** Preferências do player e Modo Foco vindas do processo principal. Valor estranho vira o padrão. */
function configDo(dados: unknown): ConfigPaginaInsta {
  if (dados === null || typeof dados !== 'object') return CONFIG_PADRAO;
  const resposta = dados as Partial<ConfigPaginaInsta>;
  return {
    velocidadePadrao: typeof resposta.velocidadePadrao === 'number' ? resposta.velocidadePadrao : 1,
    somLigadoPadrao: resposta.somLigadoPadrao === true,
    avancarReelsSozinho: resposta.avancarReelsSozinho === true,
    modoFoco: resposta.modoFoco === true,
  };
}

async function lerConfigDoPlayer(): Promise<ConfigPaginaInsta> {
  try {
    return configDo(await ipcRenderer.invoke(CANAIS_PAGINA.playerConfig));
  } catch {
    return CONFIG_PADRAO;
  }
}

/** Pedido do botão Baixar: o processo principal lê o endereço aberto e responde ok ou erro com a mensagem. */
async function pedirDownload(): Promise<ResultadoDownload> {
  try {
    return lerResultadoDoDownload(await ipcRenderer.invoke(CANAIS_PAGINA.baixarDaPagina));
  } catch {
    return lerResultadoDoDownload(null);
  }
}

/** Quando a página bloqueia o <style> do player (CSP), o processo principal insere o CSS na vista. */
const OPCOES_PLAYER: OpcoesPlayer = {
  aoBloquearEstilo: (css) => {
    ipcRenderer.invoke(CANAIS_PAGINA.inserirCss, css).catch(() => undefined);
  },
  aoBaixar: pedirDownload,
  aoDiagnosticarBarra: (dados) => {
    ipcRenderer.invoke(CANAIS_PAGINA.diagnosticoBarra, dados).catch(() => undefined);
  },
};

/** O Instagram aumenta os ícones quando o mouse passa por cima (o "pulinho"). Este CSS deixa todos parados. */
const CSS_ICONES_PARADOS = ['a[role="link"]', '[role="button"]']
  .flatMap((base) => [`${base}:hover svg`, `${base}:active svg`, `${base}:hover div:has(> svg)`, `${base}:active div:has(> svg)`, `${base}:hover div:has(> div > svg)`, `${base}:active div:has(> div > svg)`])
  .join(',')
  .concat('{transform:none!important;scale:none!important;transition:none!important}');

async function iniciar(): Promise<void> {
  try {
    ipcRenderer.invoke(CANAIS_PAGINA.inserirCss, CSS_ICONES_PARADOS).catch(() => undefined);
    iniciarVelocidadeAudio();
    iniciarAjusteNotificacoes();
    iniciarGestosDoMouse();
    iniciarControlesReels();
    iniciarDockMensagens();
    iniciarMelhoriasPesquisa();
    const configInicial = await lerConfigDoPlayer();
    iniciarModoFoco(configInicial.modoFoco);
    iniciarPlayer(configInicial, OPCOES_PLAYER);
    definirAvancarReelsSozinho(configInicial.avancarReelsSozinho);
    // Preferências mudadas no painel (velocidade, som padrão, avanço no Reels e Modo Foco) chegam aqui e aplicam na hora.
    ipcRenderer.on(CANAIS_PAGINA.playerConfigMudou, (_evento, dados: unknown) => {
      const configNova = configDo(dados);
      definirModoFoco(configNova.modoFoco);
      iniciarPlayer(configNova, OPCOES_PLAYER);
      definirAvancarReelsSozinho(configNova.avancarReelsSozinho);
    });
    // Por último: se a lista falhar, os outros recursos da página já estão de pé.
    iniciarRespostasDoDirect();
    iniciarPrivacidadeDoDirect();
  } catch {
    // A página segue funcionando sem os extras: um erro aqui nunca pode derrubar o Instagram.
  }
}

// O preload roda antes de a página existir: espera o documento ficar pronto antes de observar o DOM.
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void iniciar(), { once: true });
} else {
  void iniciar();
}
