import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { nativeImage, session, type WebContents, type WebContentsView } from 'electron';
import { particaoDaConta } from '../../core/contas';
import { ErroApp } from '../../core/erros';
import { userAgentChrome } from '../../desktop/janelas';
import { miniaturaDeFotoBaixada } from '../../desktop/miniatura-foto';
import {
  cabecalhosApi,
  caminhoDaApiValido,
  criarRitmoDaConta,
  montarScriptFetch,
  ORIGEM_INSTAGRAM,
  respostaDaPagina,
  type ClienteApi,
  type ClienteDaConta,
  type RespostaApi
} from '../nucleo/api-instagram';
import { erroDeEspera } from '../nucleo/espera-instagram';
import { hostDeMidiaAceito } from '../nucleo/midia';
import { contagensDaPaginaValidas, fotoDePerfilAceita, montarScriptDoPerfilDaPagina, perfilDaPaginaValido } from '../nucleo/perfil';
import type { ContaId } from '../nucleo/tipos';
import { registrarFormatoInesperado, registrarPerfilDaPaginaSemUsuario, respostaTemChaves } from './diagnostico';
import type { EsperaInstagram } from './espera-instagram';

/** Tempo máximo de uma chamada de dados. */
const PRAZO_CHAMADA_MS = 25_000;
/** Tempo máximo para a página da conta carregar antes de uma chamada. */
const PRAZO_PAGINA_MS = 20_000;
/** Tempo máximo para baixar um arquivo de mídia. */
const PRAZO_DOWNLOAD_MS = 10 * 60_000;
/** Foto de perfil maior que isso não é lida. */
const LIMITE_BYTES_FOTO = 5 * 1024 * 1024;
export const MENSAGEM_REDE = 'Não consegui falar com o Instagram. Confira a internet e tente de novo.';

/** Vista de cada conta e endereço da conta no Instagram. O processo principal informa ao iniciar (definirAcessoAsContas). */
export interface AcessoAsContas {
  vistaDaConta(id: ContaId): WebContentsView | null;
  /** Em produção, https://www.instagram.com/. Nos testes, a página simulada. */
  urlDaConta: string;
  /** Espera guardada de cada conta (disco). Toda chamada à conta confere a espera antes de sair. */
  espera: EsperaInstagram;
}

let acesso: AcessoAsContas | null = null;
/** Um cliente por conta: fila e espera são da conta, então todas as chamadas dela passam por ele. */
const clientesDasContas = new Map<ContaId, ClienteDaConta>();

/** Liga as chamadas às vistas das contas. Chamar uma vez, ao iniciar. */
export function definirAcessoAsContas(novo: AcessoAsContas): void {
  acesso = novo;
}

function sessaoDaConta(contaId: ContaId): Electron.Session {
  return session.fromPartition(particaoDaConta(contaId));
}

/** Cookies do Instagram da conta (nome e valor). Usados só para achar o id da conta logada. */
export async function cookiesDaConta(contaId: ContaId): Promise<Array<{ name: string; value: string }>> {
  const cookies = await sessaoDaConta(contaId).cookies.get({ url: ORIGEM_INSTAGRAM });
  return cookies.map((cookie) => ({ name: cookie.name, value: cookie.value }));
}

/** Sessão sem login do diagnóstico. Sem "persist:": não grava nada em disco e não leva cookies de conta. */
const PARTICAO_SEM_LOGIN = 'diagnostico-anonimo';

/**
 * Chamada de leitura SEM login, só para o diagnóstico. Sai pelo endereço das contas (em testes, a página simulada),
 * numa sessão própria e vazia. Falha de rede ou de tempo vira IG_REDE.
 */
export async function obterSemLogin(caminho: string): Promise<RespostaApi> {
  if (!caminhoDaApiValido(caminho)) throw new ErroApp('Endereço do Instagram não permitido.', 'IG_CAMINHO');
  const endereco = new URL(caminho, acesso?.urlDaConta ?? ORIGEM_INSTAGRAM);
  let resposta: Response;
  try {
    resposta = await session.fromPartition(PARTICAO_SEM_LOGIN).fetch(endereco.toString(), {
      method: 'GET',
      headers: { ...cabecalhosApi(null), 'User-Agent': userAgentChrome() },
      signal: AbortSignal.timeout(PRAZO_CHAMADA_MS)
    });
  } catch {
    throw new ErroApp(MENSAGEM_REDE, 'IG_REDE');
  }
  const texto = await resposta.text().catch(() => null);
  if (texto === null) throw new ErroApp(MENSAGEM_REDE, 'IG_REDE');
  let json: unknown = null;
  try {
    json = JSON.parse(texto);
  } catch {
    json = null;
  }
  return { status: resposta.status, json };
}

/** Espera guardada das contas. Ligada ao iniciar (definirAcessoAsContas). Sem ela, nenhuma chamada à conta sai. */
function esperaDoAcesso(): EsperaInstagram {
  if (acesso === null) throw new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
  return acesso.espera;
}

/**
 * Cliente de dados da conta. Cada chamada roda DENTRO da página da própria conta (executeJavaScript), como se fosse o
 * site chamando, para o Instagram ver o contexto de navegador real. Fila e espera ficam no cliente da conta.
 * Só aceita caminhos da API do Instagram (/api/v1/...). Só leitura (GET).
 */
export function clienteDaConta(contaId: ContaId): ClienteDaConta {
  let cliente = clientesDasContas.get(contaId);
  if (cliente === undefined) {
    cliente = criarRitmoDaConta(clienteNaPagina(contaId), {
      agora: () => Date.now(),
      esperar: (ms) => new Promise<void>((resolver) => setTimeout(resolver, ms)),
      sortear: () => Math.random(),
      esperaAte: () => esperaDoAcesso().ateQuando(contaId),
      aoPedirEspera: (trecho, chamada) =>
        esperaDoAcesso().registrarSinal(contaId, {
          origem: 'API',
          trecho,
          chamada: chamada?.rotulo,
          tipo: trecho === 'verificacao' ? 'verificacao' : 'limite'
        })
    });
    clientesDasContas.set(contaId, cliente);
  }
  return cliente;
}

/** Faz a chamada dentro da página da conta. Falha de página, de tempo ou de rede vira IG_REDE. */
function clienteNaPagina(contaId: ContaId): ClienteApi {
  return {
    async obter(caminho: string): Promise<RespostaApi> {
      const script = montarScriptFetch(caminho);
      const conteudo = await paginaDaContaPronta(contaId);
      // Fora do Instagram (ex.: login pelo Facebook em curso): conta não logada. A home não é carregada aqui.
      if (conteudo === null) return { status: 401, json: null };
      let bruto: unknown;
      try {
        bruto = await comPrazo(conteudo.executeJavaScript(script), PRAZO_CHAMADA_MS);
      } catch {
        throw new ErroApp(MENSAGEM_REDE, 'IG_REDE');
      }
      const resposta = respostaDaPagina(bruto);
      // Sucesso sem objeto com chaves: formato que o app não conhece. Guarda o diagnóstico (só nomes de chaves).
      if (resposta.status >= 200 && resposta.status < 300 && !respostaTemChaves(resposta.json)) {
        void registrarFormatoInesperado(caminho, resposta.json);
      }
      return resposta;
    }
  };
}

/**
 * Página da conta pronta para chamadas: espera ela terminar de carregar (com prazo). Fora do Instagram (ex.: login
 * pelo Facebook em curso) devolve null e NÃO carrega a home: isso derrubaria esse login. Vista destruída lança IG_REDE.
 */
export async function paginaDaContaPronta(contaId: ContaId): Promise<WebContents | null> {
  const atual = acesso;
  const vista = atual?.vistaDaConta(contaId) ?? null;
  if (atual === null || vista === null || vista.webContents.isDestroyed()) {
    throw new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
  }
  const conteudo = vista.webContents;
  if (conteudo.isLoading()) await esperarCarregamento(conteudo, PRAZO_PAGINA_MS);
  if (conteudo.isDestroyed()) {
    throw new ErroApp('Não consegui abrir o Instagram nesta conta. Confira a internet e tente de novo.', 'IG_REDE');
  }
  return naOrigemDaConta(conteudo.getURL(), atual.urlDaConta) ? conteudo : null;
}

/** Está no Instagram: mesmo endereço da conta, ou https em instagram.com e subdomínios. */
function naOrigemDaConta(atual: string, urlDaConta: string): boolean {
  const pagina = lerUrl(atual);
  const conta = lerUrl(urlDaConta);
  if (pagina === null || conta === null) return false;
  if (pagina.protocol === conta.protocol && pagina.host === conta.host) return true;
  return pagina.protocol === 'https:' && (pagina.hostname === 'instagram.com' || pagina.hostname.endsWith('.instagram.com'));
}

function lerUrl(texto: string): URL | null {
  try {
    return new URL(texto);
  } catch {
    return null;
  }
}

/** Espera a página parar de carregar, com prazo. Não lança: quem chama confere o endereço depois. */
async function esperarCarregamento(conteudo: WebContents, prazoMs: number): Promise<void> {
  const limite = Date.now() + prazoMs;
  while (!conteudo.isDestroyed() && conteudo.isLoading() && Date.now() < limite) {
    await new Promise<void>((resolver) => setTimeout(resolver, 250));
  }
}

/** Espera a promessa por no máximo ms. Passou disso, rejeita; a promessa original segue por conta própria. */
export function comPrazo<T>(promessa: Promise<T>, ms: number): Promise<T> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<never>((_, rejeitar) => {
    temporizador = setTimeout(() => rejeitar(new Error(`estourou ${ms} ms`)), ms);
  });
  return Promise.race([promessa, prazo]).finally(() => clearTimeout(temporizador));
}

/** Baixa um arquivo de mídia com a sessão da conta e grava no caminho. Só endereços de mídia do Instagram. */
export async function baixarArquivoDaConta(contaId: ContaId, url: string, caminho: string): Promise<void> {
  if (!hostDeMidiaAceito(url)) {
    throw new ErroApp('Endereço de mídia não permitido.', 'IG_URL_RECUSADA');
  }
  // Conta em espera do Instagram: nenhum arquivo é pedido.
  const ateEspera = await esperaDoAcesso().ateQuando(contaId);
  if (ateEspera !== null) throw erroDeEspera(ateEspera);
  const sessao = sessaoDaConta(contaId);
  let resposta: Response;
  try {
    resposta = await sessao.fetch(url, {
      method: 'GET',
      headers: { 'User-Agent': userAgentChrome(), Referer: `${ORIGEM_INSTAGRAM}/` },
      signal: AbortSignal.timeout(PRAZO_DOWNLOAD_MS)
    });
  } catch {
    throw new ErroApp('Não consegui baixar o arquivo. Confira a internet e tente de novo.', 'IG_REDE');
  }
  // 429 no arquivo também é pedido de espera do Instagram: a conta para e a mensagem traz a hora.
  if (resposta.status === 429) {
    const ate = await esperaDoAcesso().registrarSinal(contaId, { origem: 'arquivo', trecho: 'HTTP 429' });
    throw erroDeEspera(ate);
  }
  if (!resposta.ok || resposta.body === null) {
    throw new ErroApp(`O Instagram recusou o download (${resposta.status}). Abra o conteúdo na conta e tente de novo.`, 'IG_DOWNLOAD');
  }
  await mkdir(dirname(caminho), { recursive: true });
  // Grava em ".parcial" e só renomeia no fim: download que cai no meio não deixa arquivo quebrado com o nome final.
  const parcial = `${caminho}.parcial`;
  try {
    await pipeline(Readable.fromWeb(resposta.body as never), createWriteStream(parcial));
    await rename(parcial, caminho);
  } catch {
    await rm(parcial, { force: true }).catch(() => undefined);
    throw new ErroApp('O download parou no meio. Confira a internet e tente de novo.', 'IG_REDE');
  }
}

/**
 * Baixa a foto de perfil e devolve uma miniatura 96x96 em data URL (os bytes, não o endereço, que expira). Null se a
 * foto não passar nas regras (fotoDePerfilAceita, tamanho e conteúdo), se não baixar ou se a conta estiver em espera.
 * Um 429 registra espera do Instagram, como o download de arquivo. Quem chama mantém a foto que já está guardada.
 */
export async function miniaturaDaFotoDoPerfil(contaId: ContaId, url: string | null): Promise<string | null> {
  if (url === null || !fotoDePerfilAceita(url)) return null;
  try {
    // Conta em espera do Instagram: a foto não é pedida.
    if ((await esperaDoAcesso().ateQuando(contaId)) !== null) return null;
    const resposta = await sessaoDaConta(contaId).fetch(url, {
      headers: { 'User-Agent': userAgentChrome(), Referer: `${ORIGEM_INSTAGRAM}/` },
      signal: AbortSignal.timeout(PRAZO_CHAMADA_MS)
    });
    if (resposta.status === 429) {
      await esperaDoAcesso().registrarSinal(contaId, { origem: 'arquivo', trecho: 'HTTP 429' });
      return null;
    }
    if (!resposta.ok || !(resposta.headers.get('content-type') ?? '').startsWith('image/')) return null;
    const bytes = Buffer.from(await resposta.arrayBuffer());
    if (bytes.length === 0 || bytes.length > LIMITE_BYTES_FOTO) return null;
    return miniaturaDeFotoBaixada(nativeImage.createFromBuffer(bytes));
  } catch {
    return null;
  }
}

/**
 * Usuário e foto da conta, lidos da barra lateral da própria página (quando a API de perfil falha). Sem chamada à API.
 * Sem o link na barra lateral, procura na coluna esquerda da página, mas só aceita esse link se o @ for o guardado
 * (usuarioGuardado; ver perfilDaPaginaValido). Sem usuário, grava no diagnóstico só as contagens.
 * Null se a página não estiver no Instagram, se não achar o perfil ou se o que devolver não passar na validação.
 */
export async function lerPerfilDaPagina(
  contaId: ContaId,
  usuarioGuardado: string | null
): Promise<{ usuario: string; fotoUrl: string | null } | null> {
  try {
    const conteudo = await paginaDaContaPronta(contaId);
    if (conteudo === null) return null;
    const bruto = await comPrazo(conteudo.executeJavaScript(montarScriptDoPerfilDaPagina()), PRAZO_CHAMADA_MS);
    const perfil = perfilDaPaginaValido(bruto, usuarioGuardado);
    if (perfil === null) {
      const contagens = contagensDaPaginaValidas(bruto);
      if (contagens !== null) void registrarPerfilDaPaginaSemUsuario(contagens);
    }
    return perfil;
  } catch {
    return null;
  }
}

/**
 * Lê a mídia visível ou aberta diretamente da página do Instagram na conta.
 * Funciona mesmo no feed (/) ou reels (/reels/) sem depender do endpoint móvel da API.
 */
export async function obterMidiaDaPagina(contaId: ContaId): Promise<import('../nucleo/tipos').MidiaInsta | null> {
  try {
    const conteudo = await paginaDaContaPronta(contaId);
    if (conteudo === null) return null;
    const script = `(() => {
      try {
        const dialogo = document.querySelector('div[role="dialog"]');
        const raiz = dialogo || document;
        const linkPost = raiz.querySelector('a[href*="/p/"], a[href*="/reel/"]');
        const linkHref = linkPost ? linkPost.getAttribute('href') : '';
        let codigo = '';
        // A rota da página diz qual post (ou story) está aberto: vem antes do primeiro link, que pode ser de outro post.
        const matchCodigo =
          location.pathname.match(/\\/(?:p|reel|reels)\\/(?<cod>[A-Za-z0-9_-]+)/) ||
          location.pathname.match(/\\/stories\\/[^/]+\\/(?<cod>\\d+)/) ||
          (linkHref || '').match(/\\/(?:p|reel|reels)\\/(?<cod>[A-Za-z0-9_-]+)/);
        if (matchCodigo && matchCodigo.groups && matchCodigo.groups.cod) codigo = matchCodigo.groups.cod;

        let autor = '';
        const linkAutor = raiz.querySelector('header a[role="link"], header a[href^="/"], a[role="link"][tabindex="0"]');
        if (linkAutor) {
          const texto = linkAutor.textContent ? linkAutor.textContent.trim().replace(/^@/, '') : '';
          if (texto && !texto.includes(' ') && texto.length <= 30) autor = texto;
        }

        const videos = Array.from(raiz.querySelectorAll('video'));
        let videoAlvo = videos.find((v) => !v.paused && v.currentSrc);
        if (!videoAlvo) {
          videoAlvo = videos.find((v) => {
            const rect = v.getBoundingClientRect();
            return v.currentSrc && rect.width > 150 && rect.height > 150;
          }) || videos[0];
        }

        if (videoAlvo && videoAlvo.currentSrc) {
          return {
            codigo: codigo || 'video_' + Date.now(),
            autor: autor || 'instagram',
            tipo: 'reel',
            tiradaEm: 0,
            legenda: '',
            arquivos: [{
              tipo: 'video',
              url: videoAlvo.currentSrc,
              largura: videoAlvo.videoWidth || 0,
              altura: videoAlvo.videoHeight || 0,
              extensao: 'mp4'
            }]
          };
        }

        const imagens = Array.from(raiz.querySelectorAll('article img, div[role="dialog"] img'));
        const imagemAlvo = imagens.find((img) => {
          const rect = img.getBoundingClientRect();
          return img.src && rect.width > 200 && rect.height > 200 && !img.src.includes('profile');
        });
        if (imagemAlvo && imagemAlvo.src) {
          return {
            codigo: codigo || 'foto_' + Date.now(),
            autor: autor || 'instagram',
            tipo: 'post',
            tiradaEm: 0,
            legenda: '',
            arquivos: [{
              tipo: 'foto',
              url: imagemAlvo.currentSrc || imagemAlvo.src,
              largura: imagemAlvo.naturalWidth || 0,
              altura: imagemAlvo.naturalHeight || 0,
              extensao: 'jpg'
            }]
          };
        }
        return null;
      } catch {
        return null;
      }
    })()`;
    const resultado = (await comPrazo(conteudo.executeJavaScript(script), PRAZO_CHAMADA_MS)) as import('../nucleo/tipos').MidiaInsta | null;
    return resultado;
  } catch {
    return null;
  }
}
