/** Endereço do Telegram Web usado para abrir a conta, sem Electron e sem Node. */
export const ORIGEM_TELEGRAM = 'https://web.telegram.org';
export const ENDERECO_TELEGRAM = 'https://web.telegram.org/k/';
export const NOME_PADRAO_TELEGRAM = 'Telegram';

/** Confere se o texto é um endereço https do Telegram Web (o host tem de ser exatamente web.telegram.org). */
export function ehEnderecoDoTelegram(texto: string): boolean {
  try {
    const endereco = new URL(texto);
    return endereco.protocol === 'https:' && endereco.hostname === 'web.telegram.org';
  } catch {
    return false;
  }
}

/** Maior contagem que o título do Telegram pode trazer. Acima disso o valor é cortado. */
const LIMITE_CONTAGEM_TELEGRAM = 100000;

/**
 * Número de notificações que o Telegram Web põe no começo do título quando a conta fica ociosa: "3 notificações" dá 3.
 * Título sem esse prefixo dá 0, inclusive com espaço antes do número ou sem espaço depois dele.
 */
export function lerContagemDoTituloTelegram(titulo: string): number {
  if (typeof titulo !== 'string') {
    return 0;
  }
  const achado = /^(\d+) /.exec(titulo);
  return achado === null ? 0 : Math.min(Number(achado[1]), LIMITE_CONTAGEM_TELEGRAM);
}

/** Intervalo entre duas leituras da foto do próprio perfil no Telegram, com a conta na frente. */
export const INTERVALO_FOTO_TELEGRAM_MS = 600_000;
/** Espera até a próxima tentativa quando a página não pôde ser lida agora (conta oculta, menu aberto pela pessoa). */
export const INTERVALO_NOVA_TENTATIVA_FOTO_TELEGRAM_MS = 60_000;

/** O que a leitura da foto do Telegram devolveu. */
export type ResultadoLeituraFotoTelegram =
  | { tipo: 'foto'; dataUrl: string }
  | { tipo: 'sem-foto' }
  | { tipo: 'adiada' }
  | { tipo: 'falha'; motivo: string };

/**
 * Lê a resposta da página (ver SCRIPT_FOTO_DO_TELEGRAM). Só vira foto quando há data URL de imagem; qualquer outra forma
 * vira falha com motivo. Nunca lança.
 */
export function interpretarLeituraFotoTelegram(bruto: unknown): ResultadoLeituraFotoTelegram {
  if (typeof bruto !== 'object' || bruto === null) {
    return { tipo: 'falha', motivo: 'O Telegram não devolveu a leitura da foto.' };
  }
  const resposta = bruto as Record<string, unknown>;
  if (resposta.adiada === true) {
    return { tipo: 'adiada' };
  }
  if (resposta.semFoto === true) {
    return { tipo: 'sem-foto' };
  }
  if (typeof resposta.dataUrl === 'string' && resposta.dataUrl.startsWith('data:image/')) {
    return { tipo: 'foto', dataUrl: resposta.dataUrl };
  }
  if (typeof resposta.motivo === 'string' && resposta.motivo.length > 0) {
    return { tipo: 'falha', motivo: resposta.motivo };
  }
  return { tipo: 'falha', motivo: 'A página do Telegram devolveu uma leitura em formato desconhecido.' };
}

/**
 * Quando a foto deve ser lida de novo, em milissegundos: 1 min depois de uma leitura adiada (conta oculta) e 10 min depois
 * das demais (foto, sem foto ou falha).
 */
export function proximaLeituraFotoTelegram(resultado: ResultadoLeituraFotoTelegram, agora: number): number {
  const espera = resultado.tipo === 'adiada' ? INTERVALO_NOVA_TENTATIVA_FOTO_TELEGRAM_MS : INTERVALO_FOTO_TELEGRAM_MS;
  return agora + espera;
}

/**
 * Script que a página do Telegram Web K roda para ler a foto do próprio perfil. Só age com a conta na frente: o menu
 * hambúrguer só mostra o avatar quando é aberto, e abrir o menu em vista oculta deixa o menu aberto ao voltar à tela.
 * Abre o menu, espera o avatar do próprio perfil (data-peer-id igual ao id da conta em user_auth), lê a foto e fecha o
 * menu logo em seguida. Devolve a foto em JPEG 96x96. Não digita nem lê textos da conversa.
 */
export const SCRIPT_FOTO_DO_TELEGRAM = `(() => new Promise((resolver) => {
  if (document.visibilityState !== 'visible') { resolver({ adiada: true }); return; }
  let ua = null;
  try { ua = JSON.parse(localStorage.getItem('user_auth') || 'null'); } catch (erro) { ua = null; }
  const idProprio = ua && ua.id != null ? String(ua.id) : null;
  if (idProprio === null) { resolver({ motivo: 'A conta do Telegram não tem o id guardado (user_auth).' }); return; }
  const botao = document.querySelector('.sidebar-header .btn-menu-toggle');
  if (!botao) { resolver({ motivo: 'O botão do menu do Telegram não foi encontrado.' }); return; }
  const menuAberto = () => botao.getAttribute('aria-expanded') === 'true' || document.querySelector('.btn-menu.active') !== null;
  if (menuAberto()) { resolver({ adiada: true }); return; }
  const acharAvatar = () => Array.from(document.querySelectorAll('.btn-menu .btn-menu-item .avatar[data-peer-id]'))
    .find((item) => item.getAttribute('data-peer-id') === idProprio) || null;
  const fechar = (depois) => {
    if (menuAberto()) botao.click();
    requestAnimationFrame(() => {
      if (menuAberto()) botao.click();
      depois();
    });
  };
  const lerFoto = (avatar) => {
    const img = avatar.querySelector('img');
    if (img === null) return { semFoto: true };
    if (!img.complete || img.naturalWidth === 0) return { adiada: true };
    if (Math.min(img.naturalWidth, img.naturalHeight) < 32) return { motivo: 'A foto do próprio perfil é menor que o mínimo de 32 px.' };
    const lado = Math.min(img.naturalWidth, img.naturalHeight);
    const tela = document.createElement('canvas');
    tela.width = 96;
    tela.height = 96;
    const contexto = tela.getContext('2d');
    if (contexto === null) return { motivo: 'O navegador não deu acesso ao desenho da foto (canvas).' };
    contexto.drawImage(img, (img.naturalWidth - lado) / 2, (img.naturalHeight - lado) / 2, lado, lado, 0, 0, 96, 96);
    return { proprio: true, dataUrl: tela.toDataURL('image/jpeg', 0.85) };
  };
  let quadros = 0;
  const esperar = () => requestAnimationFrame(() => {
    quadros += 1;
    const avatar = acharAvatar();
    const img = avatar ? avatar.querySelector('img') : null;
    const pronto = menuAberto() && avatar !== null && (img === null || img.complete);
    if (!pronto && quadros < 12) { esperar(); return; }
    if (avatar === null || !menuAberto()) {
      fechar(() => resolver({ motivo: avatar === null ? 'O menu do Telegram não mostrou o próprio perfil.' : 'O menu do Telegram não abriu.' }));
      return;
    }
    let resposta;
    try { resposta = lerFoto(avatar); } catch (erro) { resposta = { motivo: 'Erro ao ler a foto do Telegram (' + String(erro && erro.message).slice(0, 120) + ').' }; }
    fechar(() => resolver(resposta));
  });
  botao.click();
  esperar();
}))()`;
