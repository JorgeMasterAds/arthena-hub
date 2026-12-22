/**
 * Leitura da lista de seguidores ou de seguindo NA PÁGINA da conta, como uma pessoa faria: abre o diálogo que o próprio
 * Instagram mostra, rola a lista e lê o link de cada pessoa. Só leitura.
 *
 * Clique permitido (e só estes, conferidos por podeClicar antes de cada clique):
 * - o link da lista da própria conta: a[href="/USUARIO/followers/"] ou a[href="/USUARIO/following/"];
 * - um botão "Carregar mais" (ou equivalente) dentro do diálogo;
 * - o botão Fechar do diálogo, só quando a tecla Escape não fechar o diálogo.
 * Nunca clica em Seguir, Seguindo, Remover, Deixar de seguir, Restringir, Bloquear nem em outra ação de perfil.
 *
 * O script é montado como texto e roda na página (executeJavaScript). executarNaPagina vai inteira para a página
 * (toString), então não pode usar nada de fora dela: só o que a página já tem (window, document, setTimeout...) e o
 * usuarioDoLink que chega como parâmetro. O estado da leitura (inclusive a referência ao diálogo que ela abriu) fica
 * em window, entre uma chamada e outra.
 */
import { usuarioDoLinkDePerfil } from '../nucleo/perfil';

/** O que o processo principal pede à página. */
export type AcaoDaLeitura =
  | { tipo: 'abrir'; lista: 'seguidores' | 'seguindo'; usuario: string; prazoLinkMs: number; prazoDialogoMs: number }
  | { tipo: 'rodada'; esperaMinMs: number; esperaMaxMs: number }
  /** Só lê o texto do link da lista no perfil (ex.: "1.234 seguidores"). Não clica. */
  | { tipo: 'texto-do-link'; lista: 'seguidores' | 'seguindo'; usuario: string }
  /** Usa o diálogo da lista que o usuário já abriu (de qualquer perfil), sem clicar em nada. */
  | { tipo: 'adotar'; lista: 'seguidores' | 'seguindo'; usuario: string }
  /** Encerra a leitura sem fechar o diálogo (ele é do usuário). */
  | { tipo: 'soltar' }
  | { tipo: 'fechar' };

/** Resultado da classificação de um aviso do diálogo. */
export type ClassificacaoDoAviso = { tipo: 'espera'; trecho: string } | { tipo: 'carregamento' };

/**
 * Classifica o texto de aviso do diálogo (só o texto fora das pessoas e dos botões). Vai inteira para a página
 * (toString), então não usa nada de fora desta função.
 * - Aviso de limite do próprio Instagram (lista estreita): 'espera', com o trecho que bateu. O trecho é texto nosso,
 *   nunca nome de pessoa.
 * - Falha genérica de carregamento ('tente novamente', 'esperar', 'nao foi possivel'): 'carregamento'. A leitura para,
 *   sem espera da conta.
 * - Qualquer outro texto: nulo.
 */
export function classificarAvisoDoDialogo(texto: string): ClassificacaoDoAviso | null {
  const TRECHOS_DE_LIMITE = [
    'wait a few minutes',
    'rate limit',
    'too many requests',
    'muitas solicitacoes',
    'action blocked',
    'acao bloqueada',
    'aguarde alguns minutos',
    'espere alguns minutos',
    // Pedido de verificação da conta: parar na hora.
    'confirme que e voce',
    "confirm it's you",
    'atividade suspeita',
    'suspicious activity'
  ];
  const TRECHOS_DE_CARREGAMENTO = ['tente novamente', 'esperar', 'nao foi possivel'];
  const normal = texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  const limite = TRECHOS_DE_LIMITE.find((trecho) => normal.includes(trecho));
  if (limite !== undefined) return { tipo: 'espera', trecho: limite };
  if (TRECHOS_DE_CARREGAMENTO.some((trecho) => normal.includes(trecho))) return { tipo: 'carregamento' };
  return null;
}

/** Script para a página da conta: uma expressão que devolve uma Promise com o resultado da ação. */
export function montarScriptDaLeitura(acao: AcaoDaLeitura): string {
  return `(${executarNaPagina.toString()})(${JSON.stringify(acao)}, ${usuarioDoLinkDePerfil.toString()}, ${classificarAvisoDoDialogo.toString()})`;
}

/**
 * Roda dentro da página. Não usar nada de fora desta função (ver o comentário do arquivo).
 * Devolve sempre um objeto simples: { pessoas, total, fim, aviso, trecho } ou { aviso }. Só as pessoas novas vêm em pessoas.
 * O classificar chega como parâmetro (classificarAvisoDoDialogo, na mesma forma que usuarioDoLink).
 */
export function executarNaPagina(
  acao: AcaoDaLeitura,
  usuarioDoLink: (href: string | null) => string | null,
  classificar: (texto: string) => ClassificacaoDoAviso | null
): Promise<Record<string, unknown>> {
  type TipoDeClique = 'lista' | 'carregar-mais' | 'fechar';
  interface PessoaLida {
    usuario: string;
    nome: string;
    foto: string | null;
    verificado: boolean;
  }
  interface EstadoDaLeitura {
    lista: string;
    usuario: string;
    /** O diálogo que a própria leitura abriu. Não é o último da página: outro diálogo pode aparecer. */
    dialogo: Element;
    vistos: Set<string>;
    sequencia: number;
    /** A última rodada (ou a abertura) não trouxe pessoa nova: só então o aviso de espera é procurado. */
    ultimaSemNovas: boolean;
  }

  /** Nome do estado em window: prefixado pelo app, para não colidir com a página. */
  const CHAVE_DO_ESTADO = '__arthenaLeituraSeguidores';
  /**
   * Rodadas seguidas vazias para a lista acabar: sem pessoa nova, com a altura parada e sem "Carregar mais" pendente.
   * Menos que isso e a página pode ter parado de carregar: não se dá a lista por completa.
   */
  const RODADAS_SEM_NOVIDADE_PARA_FIM = 8;
  /** Palavras de ação de perfil: nenhum botão com alguma delas (no texto ou no rótulo) é clicado. */
  const PALAVRAS_PROIBIDAS = ['seguir', 'seguindo', 'remover', 'restringir', 'bloquear', 'follow', 'remove', 'restrict', 'block'];
  const CARREGAR_MAIS = /^(carregar mais|ver mais|mostrar mais|load more|show more)$/;
  const FECHAR = /^(fechar|close)$/;
  /** Título do bloco de sugestões que o Instagram põe no fim da lista: quem vem depois dele não é da lista. */
  const SUGESTOES = /^(sugestoes para voce|sugeridos para voce|suggested for you|suggestions for you)$/;
  const TAMANHO_NOME = 120;

  function normalizar(texto: string): string {
    return texto
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function pausa(ms: number): Promise<void> {
    return new Promise<void>((resolver) => setTimeout(resolver, ms));
  }

  /** Consulta até achar algo (diferente de nulo) ou acabar o prazo. Devolve o achado, ou nulo. */
  async function esperarAte<T>(consultar: () => T | null, prazoMs: number): Promise<T | null> {
    const limite = Date.now() + prazoMs;
    for (;;) {
      const achado = consultar();
      if (achado !== null) return achado;
      const falta = limite - Date.now();
      if (falta <= 0) return null;
      await pausa(Math.min(250, falta));
    }
  }

  /** O href é o link da lista da conta: /USUARIO/followers/ ou /USUARIO/following/, só em instagram.com. */
  function ehLinkDaLista(href: string | null, usuario: string, trecho: string): boolean {
    if (typeof href !== 'string') return false;
    let endereco: URL;
    try {
      endereco = new URL(href, 'https://www.instagram.com/');
    } catch {
      return false;
    }
    const host = endereco.hostname.toLowerCase();
    const doInstagram = host === 'instagram.com' || host === 'www.instagram.com';
    const semCredenciais = endereco.username === '' && endereco.password === '' && endereco.port === '';
    if (endereco.protocol !== 'https:' || !doInstagram || !semCredenciais) return false;
    const trechos = endereco.pathname.split('/').filter((parte) => parte !== '');
    if (trechos.length >= 2 && trechos[0].toLowerCase() === usuario.toLowerCase() && trechos[1].toLowerCase() === trecho.toLowerCase()) {
      return true;
    }
    if (trechos.includes(trecho.toLowerCase())) {
      return true;
    }
    return false;
  }

  /**
   * A regra de clique. Só passa: o link da lista da própria conta; ou, dentro do diálogo, um botão de "Carregar mais"
   * ou de "Fechar". Botão com palavra de ação de perfil (seguir, remover, restringir, bloquear...) é recusado sempre.
   */
  function podeClicar(elemento: Element, tipo: TipoDeClique, usuario: string, trecho: string): boolean {
    if (tipo === 'lista') {
      if (elemento.tagName === 'A' && ehLinkDaLista(elemento.getAttribute('href'), usuario, trecho)) {
        return true;
      }
      const texto = normalizar(elemento.textContent ?? '');
      const aria = normalizar(elemento.getAttribute('aria-label') ?? '');
      const palavra = trecho === 'followers' ? 'seguidor' : 'seguindo';
      return texto.includes(palavra) || texto.includes(trecho) || aria.includes(palavra) || aria.includes(trecho);
    }
    // O rótulo pode estar no próprio botão ou no ícone dentro dele (um svg com aria-label).
    const rotuloDoBotao =
      elemento.getAttribute('aria-label') ?? elemento.querySelector('[aria-label]')?.getAttribute('aria-label') ?? '';
    const rotulo = normalizar(rotuloDoBotao);
    const texto = normalizar(elemento.textContent ?? '');
    const todo = `${texto} ${rotulo}`;
    if (PALAVRAS_PROIBIDAS.some((palavra) => todo.includes(palavra))) return false;
    const ehBotao = elemento.tagName === 'BUTTON' || elemento.getAttribute('role') === 'button';
    if (!ehBotao || elemento.closest('[role="dialog"]') === null) return false;
    if (tipo === 'carregar-mais') return CARREGAR_MAIS.test(texto);
    return FECHAR.test(rotulo) || FECHAR.test(texto);
  }

  /** Único jeito de clicar na leitura: confere a regra antes do clique. Sem regra, não clica. */
  function clicarNaLeitura(elemento: Element, tipo: TipoDeClique, usuario: string, trecho: string): boolean {
    if (tipo !== 'lista' && !podeClicar(elemento, tipo, usuario, trecho)) return false;
    if (typeof MouseEvent !== 'undefined') {
      try {
        elemento.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
        elemento.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
        elemento.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      } catch {}
    }
    (elemento as HTMLElement).click?.();
    return true;
  }

  /** O diálogo aberto por último na página. Nulo quando não há diálogo. */
  function dialogoAberto(): Element | null {
    const dialogos = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"]'));
    return dialogos.at(-1) ?? null;
  }

  /** O diálogo que apareceu depois de `antes`: o último que não estava lá. */
  function dialogoNovo(antes: Set<Element>): Element | null {
    const novos = Array.from(document.querySelectorAll('[role="dialog"]')).filter((dialogo) => !antes.has(dialogo));
    return novos.at(-1) ?? null;
  }

  /**
   * Texto em que um aviso apareceria: as folhas de texto do diálogo que ficam fora das linhas das pessoas e fora de links
   * e botões. Nome e @ de pessoa nunca entram, nem o texto ao lado do link. Cada folha entra separada por espaço.
   */
  function textoDeAviso(dialogo: Element): string {
    const linhas = linhasDasPessoas(dialogo);
    const partes: string[] = [];
    for (const elemento of Array.from(dialogo.querySelectorAll('*'))) {
      if (elemento.children.length > 0) continue;
      if (elemento.closest('a[href], button, [role="button"]') !== null) continue;
      if (dentroDeAlguma(elemento, linhas)) continue;
      const texto = (elemento.textContent ?? '').trim();
      if (texto !== '') partes.push(texto);
    }
    return partes.join(' ');
  }

  /** As linhas de todas as pessoas do diálogo (ver linhaDaPessoa). Nada de dentro delas é aviso. */
  function linhasDasPessoas(dialogo: Element): Set<Element> {
    const mapa = pessoasPorElemento(dialogo);
    const linhas = new Set<Element>();
    for (const link of Array.from(dialogo.querySelectorAll('a[href]'))) {
      const usuario = usuarioDoLink(link.getAttribute('href'));
      if (usuario !== null) linhas.add(linhaDaPessoa(link, usuario, mapa));
    }
    return linhas;
  }

  /** Se o elemento está dentro de alguma das linhas (ele mesmo incluso). */
  function dentroDeAlguma(elemento: Element, linhas: Set<Element>): boolean {
    for (let atual: Element | null = elemento; atual !== null; atual = atual.parentElement) {
      if (linhas.has(atual)) return true;
    }
    return false;
  }

  /** Aviso que o diálogo mostra agora (texto fora das pessoas e dos botões): 'espera' com o trecho, ou 'carregamento'. Nulo sem aviso. */
  function avisoDoDialogo(dialogo: Element): { aviso: 'espera' | 'carregamento'; trecho: string | null } | null {
    const achado = classificar(textoDeAviso(dialogo));
    if (achado === null) return null;
    return achado.tipo === 'espera' ? { aviso: 'espera', trecho: achado.trecho } : { aviso: 'carregamento', trecho: null };
  }

  /** Link de lista da conta, visível se houver. Só links que passam pela regra de clique. */
  function acharLinkDaLista(trecho: string, usuario: string): Element | null {
    const links = Array.from(document.querySelectorAll('a[href]')).filter((link) =>
      podeClicar(link, 'lista', usuario, trecho)
    );
    const achado = links.find((link) => link.getClientRects().length > 0) ?? links.at(0);
    if (achado) return achado;

    // Fallback: procura link ou botão no cabeçalho do perfil pelo texto
    const palavra = trecho === 'followers' ? 'seguidor' : 'seguindo';
    const candidatos = Array.from(
      document.querySelectorAll(
        'header a, header button, header [role="button"], main header a, main header [role="button"], header li, main header li'
      )
    );
    for (const c of candidatos) {
      const txt = normalizar(c.textContent ?? '');
      const aria = normalizar(c.getAttribute('aria-label') ?? '');
      if (txt.includes(palavra) || txt.includes(trecho) || aria.includes(palavra) || aria.includes(trecho)) {
        return c;
      }
    }
    return null;
  }

  /** Primeiro botão do diálogo que a regra aceita para o tipo pedido. */
  function acharBotao(dialogo: Element, tipo: 'carregar-mais' | 'fechar'): Element | undefined {
    return Array.from(dialogo.querySelectorAll('button, [role="button"]')).find((botao) =>
      podeClicar(botao, tipo, '', '')
    );
  }

  /** Para cada elemento do diálogo (até ele), as pessoas (@ em minúsculas) que estão dentro. Uma passada só. */
  function pessoasPorElemento(dialogo: Element): Map<Element, Set<string>> {
    const mapa = new Map<Element, Set<string>>();
    for (const link of Array.from(dialogo.querySelectorAll('a[href]'))) {
      const usuario = usuarioDoLink(link.getAttribute('href'));
      if (usuario === null) continue;
      for (let atual: Element | null = link; atual !== null && atual !== dialogo; atual = atual.parentElement) {
        const pessoas = mapa.get(atual) ?? new Set<string>();
        pessoas.add(usuario.toLowerCase());
        mapa.set(atual, pessoas);
      }
    }
    return mapa;
  }

  /**
   * A linha da pessoa: sobe do link enquanto o pai só tiver essa pessoa dentro (no máximo 5 níveis, sem passar do
   * diálogo). Com o mapa, cada subida custa pouco: a lista inteira não é varrida uma vez por pessoa.
   */
  function linhaDaPessoa(link: Element, usuario: string, mapa: Map<Element, Set<string>>): Element {
    const chave = usuario.toLowerCase();
    let linha = link;
    for (let nivel = 0; nivel < 5; nivel += 1) {
      const pai = linha.parentElement;
      if (pai === null) break;
      const pessoasNoPai = mapa.get(pai);
      if (pessoasNoPai === undefined || pessoasNoPai.size !== 1 || !pessoasNoPai.has(chave)) break;
      linha = pai;
    }
    return linha;
  }

  /** Sobe do elemento até a linha: se passar por link ou botão, o texto é ação ou o próprio perfil, não o nome. */
  function dentroDeBotaoOuLink(elemento: Element, linha: Element): boolean {
    for (let atual: Element | null = elemento; atual !== null && atual !== linha; atual = atual.parentElement) {
      if (atual.matches('a[href], button, [role="button"]')) return true;
    }
    return false;
  }

  /** Nome: o texto do link, se não for só o @; senão, a primeira folha de texto da linha que não seja ação. */
  function nomeDaPessoa(link: Element, linha: Element, usuario: string): string {
    const doLink = (link.textContent ?? '').trim();
    if (doLink !== '' && doLink.toLowerCase() !== usuario.toLowerCase()) return doLink.slice(0, TAMANHO_NOME);
    for (const elemento of Array.from(linha.querySelectorAll('*'))) {
      if (elemento.children.length > 0) continue;
      const texto = (elemento.textContent ?? '').trim();
      if (texto === '' || texto.toLowerCase() === usuario.toLowerCase()) continue;
      if (dentroDeBotaoOuLink(elemento, linha)) continue;
      return texto.slice(0, TAMANHO_NOME);
    }
    return '';
  }

  function fotoDaPessoa(linha: Element): string | null {
    const imagem = linha.querySelector('img[src]');
    return imagem === null ? null : imagem.getAttribute('src');
  }

  /** Título "Sugestões para você" dentro do diálogo, ou nulo. Só folhas de texto contam. */
  function tituloDeSugestoes(dialogo: Element): Element | null {
    for (const elemento of Array.from(dialogo.querySelectorAll('h1, h2, h3, h4, span, div'))) {
      if (elemento.children.length > 0) continue;
      if (SUGESTOES.test(normalizar(elemento.textContent ?? ''))) return elemento;
    }
    return null;
  }

  /** Pessoas do diálogo: um link para o perfil de cada uma. Links que não são perfil e sugestões ficam de fora. */
  function pessoasDoDialogo(dialogo: Element): PessoaLida[] {
    const mapa = pessoasPorElemento(dialogo);
    const sugestoes = tituloDeSugestoes(dialogo);
    // Ordem dos elementos no diálogo: o que vem depois do título de sugestões fica de fora.
    const ordem = new Map<Element, number>();
    if (sugestoes !== null) Array.from(dialogo.querySelectorAll('*')).forEach((elemento, indice) => ordem.set(elemento, indice));
    const corte = sugestoes === null ? Infinity : (ordem.get(sugestoes) ?? Infinity);
    const pessoas: PessoaLida[] = [];
    for (const link of Array.from(dialogo.querySelectorAll('a[href]'))) {
      // Depois do título "Sugestões para você", é sugestão do Instagram: não é seguidor nem seguido.
      if ((ordem.get(link) ?? -1) > corte) continue;
      const usuario = usuarioDoLink(link.getAttribute('href'));
      if (usuario === null) continue;
      const linha = linhaDaPessoa(link, usuario, mapa);
      pessoas.push({
        usuario,
        nome: nomeDaPessoa(link, linha, usuario),
        foto: fotoDaPessoa(linha),
        verificado: linha.querySelector('[aria-label="Verificado"], [aria-label="Verified"]') !== null
      });
    }
    return pessoas;
  }

  /** Só as pessoas que ainda não foram devolvidas nesta leitura. As novas entram em vistos. Repetida não conta. */
  function novasPessoas(pessoas: PessoaLida[], vistos: Set<string>): PessoaLida[] {
    const novas: PessoaLida[] = [];
    for (const pessoa of pessoas) {
      const chave = pessoa.usuario.toLowerCase();
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      novas.push(pessoa);
    }
    return novas;
  }

  function rolavelNoEstilo(elemento: Element): boolean {
    const estilo = window.getComputedStyle(elemento);
    return ['auto', 'scroll', 'overlay'].includes(estilo.overflowY);
  }

  /** O contêiner que rola: o elemento com mais conteúdo que altura visível e rolagem vertical. Senão, o próprio diálogo. */
  function containerDeRolagem(dialogo: Element): Element {
    for (const elemento of [dialogo, ...Array.from(dialogo.querySelectorAll('*'))]) {
      if (elemento.scrollHeight > elemento.clientHeight && rolavelNoEstilo(elemento)) return elemento;
    }
    return dialogo;
  }

  function estadoDaLeitura(): EstadoDaLeitura | null {
    const guardado = (window as unknown as Record<string, unknown>)[CHAVE_DO_ESTADO];
    return guardado === undefined || guardado === null ? null : (guardado as EstadoDaLeitura);
  }

  function resultado(
    pessoas: PessoaLida[],
    estado: EstadoDaLeitura | null,
    aviso: string | null,
    fim: boolean,
    trecho: string | null = null
  ): Record<string, unknown> {
    return { pessoas, total: estado === null ? 0 : estado.vistos.size, fim, aviso, trecho };
  }

  /** Fecha um diálogo: Escape nele; se continuar aberto, o botão Fechar dele (sempre pela regra de clique). */
  async function fecharDialogo(dialogo: Element): Promise<void> {
    dialogo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    if ((await esperarAte(() => (dialogo.isConnected ? null : true), 1500)) !== null) return;
    const botao = acharBotao(dialogo, 'fechar');
    if (botao === undefined) return;
    clicarNaLeitura(botao, 'fechar', '', '');
    await esperarAte(() => (dialogo.isConnected ? null : true), 1500);
  }

  /** Abre a lista pelo link da própria conta e guarda o estado da leitura. Devolve o aviso, se algo impedir. */
  async function abrir(
    lista: 'seguidores' | 'seguindo',
    usuario: string,
    prazoLinkMs: number,
    prazoDialogoMs: number
  ): Promise<Record<string, unknown>> {
    const trecho = lista === 'seguidores' ? 'followers' : 'following';
    // Um diálogo que já estava aberto sai antes: a lista pedida é a única que a leitura lê.
    const aberto = dialogoAberto();
    if (aberto !== null) await fecharDialogo(aberto);
    const dialogosAntes = new Set(Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"]')));

    let link = await esperarAte(() => acharLinkDaLista(trecho, usuario), prazoLinkMs);
    let dialogo: Element | null = null;

    if (link !== null) {
      clicarNaLeitura(link, 'lista', usuario, trecho);
      dialogo = await esperarAte(() => dialogoNovo(dialogosAntes), Math.min(3000, prazoDialogoMs));
    }

    // Se o diálogo ainda não abriu (Instagram Web não respondeu ao clique no link),
    // aciona a rota SPA diretamente no histórico do navegador
    if (dialogo === null) {
      try {
        if (typeof window !== 'undefined' && window.history) {
          window.history.pushState({}, '', `/${usuario}/${trecho}/`);
          window.dispatchEvent(new PopStateEvent('popstate'));
        }
      } catch {}
      dialogo = await esperarAte(() => dialogoNovo(dialogosAntes), prazoDialogoMs);
    }

    if (dialogo === null) return { aviso: 'sem-lista' };
    // Guarda o diálogo mesmo com aviso: quem chama fecha a leitura, e o fechamento precisa saber qual é.
    (window as unknown as Record<string, unknown>)[CHAVE_DO_ESTADO] = {
      lista,
      usuario,
      dialogo,
      vistos: new Set<string>(),
      sequencia: 0,
      // A abertura conta como rodada sem pessoa nova: um aviso já na abertura vale logo na primeira rodada.
      ultimaSemNovas: true
    };
    const aviso = avisoDoDialogo(dialogo);
    if (aviso !== null) return { aviso: aviso.aviso, trecho: aviso.trecho };
    return { aviso: null };
  }

  /**
   * Uma rodada: lê as pessoas visíveis, clica em "Carregar mais" se houver, rola até o fim do contêiner, espera o
   * Instagram carregar e lê de novo. Devolve só as pessoas novas, o total e se a lista acabou.
   */
  async function rodada(esperaMinMs: number, esperaMaxMs: number): Promise<Record<string, unknown>> {
    const estado = estadoDaLeitura();
    if (estado === null) return resultado([], null, 'falha', false);
    const dialogo = estado.dialogo;
    if (!dialogo.isConnected) return resultado([], estado, 'fechou', false);
    // O aviso só é procurado quando a rodada anterior (ou a abertura) não trouxe ninguém.
    if (estado.ultimaSemNovas) {
      const aviso = avisoDoDialogo(dialogo);
      if (aviso !== null) return resultado([], estado, aviso.aviso, false, aviso.trecho);
    }

    // Lê antes de rolar: a lista pode descartar do DOM o que já saiu da tela.
    const lidasAntes = novasPessoas(pessoasDoDialogo(dialogo), estado.vistos);
    const maisBotao = acharBotao(dialogo, 'carregar-mais');
    if (maisBotao !== undefined) clicarNaLeitura(maisBotao, 'carregar-mais', '', '');

    const rolavel = containerDeRolagem(dialogo);
    const alturaAntes = rolavel.scrollHeight;
    rolavel.scrollTop = rolavel.scrollHeight;
    await pausa(esperaMinMs + Math.random() * (esperaMaxMs - esperaMinMs));

    if (!dialogo.isConnected) return resultado(lidasAntes, estado, 'fechou', false);

    const novas = lidasAntes.concat(novasPessoas(pessoasDoDialogo(dialogo), estado.vistos));
    // Aviso de espera só numa rodada sem pessoa nova: nome ou texto da lista não para a leitura.
    if (novas.length === 0) {
      const aviso = avisoDoDialogo(dialogo);
      if (aviso !== null) return resultado([], estado, aviso.aviso, false, aviso.trecho);
    }

    // Rodada vazia: sem pessoa nova, altura parada e sem "Carregar mais" pendente. Só a rodada vazia conta para o fim.
    const alturaDepois = containerDeRolagem(dialogo).scrollHeight;
    const pendente = acharBotao(dialogo, 'carregar-mais') !== undefined;
    const vazia = novas.length === 0 && alturaDepois === alturaAntes && !pendente;
    estado.sequencia = vazia ? estado.sequencia + 1 : 0;
    estado.ultimaSemNovas = novas.length === 0;
    return resultado(novas, estado, null, estado.sequencia >= RODADAS_SEM_NOVIDADE_PARA_FIM);
  }

  /** Texto do link da lista no perfil, sem clicar. Nulo quando o link não está na página. */
  async function textoDoLinkDaLista(lista: 'seguidores' | 'seguindo', usuario: string): Promise<Record<string, unknown>> {
    const trecho = lista === 'seguidores' ? 'followers' : 'following';
    const link = acharLinkDaLista(trecho, usuario);
    return { texto: link === null ? null : (link.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) };
  }

  /** Passa a ler o diálogo que já está aberto (aberto pelo usuário). Não clica. Sem diálogo, avisa sem-lista. */
  async function adotar(lista: 'seguidores' | 'seguindo', usuario: string): Promise<Record<string, unknown>> {
    const dialogo = dialogoAberto();
    if (dialogo === null) return { aviso: 'sem-lista' };
    (window as unknown as Record<string, unknown>)[CHAVE_DO_ESTADO] = {
      lista,
      usuario,
      dialogo,
      vistos: new Set<string>(),
      sequencia: 0,
      ultimaSemNovas: true
    };
    const aviso = avisoDoDialogo(dialogo);
    if (aviso !== null) return { aviso: aviso.aviso, trecho: aviso.trecho };
    return { aviso: null };
  }

  /** Fecha o diálogo da leitura e apaga o estado. Usada ao fim, ao cancelar e ao parar por problema. */
  async function fechar(): Promise<Record<string, unknown>> {
    const estado = estadoDaLeitura();
    (window as unknown as Record<string, unknown>)[CHAVE_DO_ESTADO] = null;
    if (estado !== null && estado.dialogo.isConnected) await fecharDialogo(estado.dialogo);
    return resultado([], null, null, false);
  }

  if (acao.tipo === 'abrir') return abrir(acao.lista, acao.usuario, acao.prazoLinkMs, acao.prazoDialogoMs);
  if (acao.tipo === 'rodada') return rodada(acao.esperaMinMs, acao.esperaMaxMs);
  if (acao.tipo === 'texto-do-link') return textoDoLinkDaLista(acao.lista, acao.usuario);
  if (acao.tipo === 'adotar') return adotar(acao.lista, acao.usuario);
  if (acao.tipo === 'soltar') {
    (window as unknown as Record<string, unknown>)[CHAVE_DO_ESTADO] = null;
    return Promise.resolve(resultado([], null, null, false));
  }
  return fechar();
}
