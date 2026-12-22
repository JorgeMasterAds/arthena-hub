import { ipcRenderer } from 'electron';
import { rotuloFaltaResposta } from '../../core/falta-responder';
import type { AcaoDaPagina, EstadoLeadDaPagina, EstadoNotaDaPagina } from '../../core/tipos';
import { CANAIS_WHATSAPP } from '../canais-locais';
import { lerTelefoneContato, lerTituloContato, lerUltimaMensagemDaConversa } from '../leitura';
import { SELETORES } from '../seletores';
import { linhaMaisProxima } from './arvore';
import { montarBotaoLembrar, montarBotaoMarca, montarChip, montarChipFaltaResposta, montarChipNota, montarMenuAcoes } from './componentes';
import {
  ITENS_CABECALHO,
  ITENS_LEMBRAR,
  type ItemMenuAcoes,
  ROTULO_BOTAO_CABECALHO,
  ROTULO_BOTAO_LEMBRAR,
  ROTULO_BOTAO_RESPOSTAS,
  ROTULO_MENU_CABECALHO,
} from './conteudo';
import {
  adaptarElemento,
  ATRIBUTO_ARTHENA,
  coletarElementos,
  criarAnfitriao,
  criarElemento,
  elementosDe,
  primeiroElemento,
  relogioDaPagina,
  retanguloDe,
} from './dom';
import {
  ESTILO_ANFITRIAO_CABECALHO,
  ESTILO_ANFITRIAO_CAIXA,
  ESTILO_ANFITRIAO_MENUS,
  ESTILO_COMPONENTES,
} from './estilos';
import { posicionarMenu } from './geometria';
import type { PedidoAbrirLinha, SeletoresLinha, SeletoresMensagem } from './pedidos';
import {
  chipNotaVisivel,
  chipVisivel,
  montarLinhaSobCursor,
  montarMensagemSobCursor,
  montarPedidoAcao,
  telefoneDaLinha,
  tituloDaLinha,
  validarAbrirLinha,
  validarEstadoLead,
  validarEstadoNota,
} from './pedidos';
import {
  ATRASO_REINJECAO_MS,
  criarDebounce,
  criarRegistroDeAusencias,
  garantirUnica,
  TETO_REINJECAO_MS,
} from './observador';
import { chaveDeComparacao } from './texto';
import { atualizarContadorTexto, iniciarContadorTexto } from './contador-texto-tela';
import { iniciarModoVertical, sincronizarModoVertical } from './vertical';
import { noDaFaixa } from './faixa-fotos';

/**
 * Orquestrador da injeção na página do WhatsApp Web: botões "Az" e de lembrar no cabeçalho (com a etapa do lead, o aviso de
 * falta de resposta e a nota do contato), botão de respostas prontas na barra de botões do rodapé (antes do emoji, da figurinha ou do
 * anexo), a leitura do que está sob o botão direito e o contador de palavras e caracteres da caixa de texto
 * (contador-texto-tela.ts).
 *
 * Regras do produto, que valem para tudo aqui:
 * - nada é enviado: o botão de respostas só insere texto na caixa (o envio é um clique da pessoa);
 * - nenhum dado da página vira HTML: todo texto entra como texto;
 * - a página não recebe nenhum dado do app além do que passa por validação (pedidos.ts).
 */

const PAPEL_CABECALHO = 'cabecalho';
const PAPEL_CAIXA = 'caixa';
const PAPEL_MENUS = 'menus';
/** Papel do próprio botão, dentro do anfitrião. O clique acha o botão por este atributo (aoClicarNoDocumento). */
const PAPEL_BOTAO_CABECALHO = 'botao-cabecalho';
const PAPEL_BOTAO_CAIXA = 'botao-caixa';
const PAPEL_BOTAO_LEMBRAR = 'botao-lembrar';
/** Chip "Nota" do cabeçalho: o clique abre a aba Notas no painel. Nunca escreve a nota na caixa de mensagem. */
const PAPEL_CHIP_NOTA = 'chip-nota';
const DURACAO_AVISO_MS = 4500;
/** Intervalo em que o chip de falta de resposta é recalculado: o tempo passa mesmo sem mudança na página. */
const INTERVALO_FALTA_RESPOSTA_MS = 60_000;

const SELETORES_LINHA: SeletoresLinha = {
  titulo: SELETORES.tituloDaLinha,
  identificador: SELETORES.identificadorDaLinha,
};

const SELETORES_MENSAGEM: SeletoresMensagem = {
  mensagem: SELETORES.blocoDeMensagem,
  texto: SELETORES.textoDaMensagem,
  audio: SELETORES.audioDaMensagem,
  identificador: ['[data-id]'],
};

interface MenuAberto {
  elemento: HTMLElement;
  ancora: HTMLElement;
}

let estadoLead: EstadoLeadDaPagina = { etapa: null, nome: null };
/** Nota do contato aberto (prévia e primeira linha), vinda do processo principal. O chip só aparece na conversa dele. */
let notaRapida: EstadoNotaDaPagina = { contato: null, previa: null, linha: null };
let menuAberto: MenuAberto | null = null;
/** Conversa aberta na última passada da injeção. Quando muda, o menu aberto fecha (as ações eram da conversa anterior). */
let contatoDaUltimaPassada: string | null = null;
let avisoAtual: { elemento: HTMLElement; relogio: number } | null = null;

const ausencias = criarRegistroDeAusencias((mensagem) => console.warn(mensagem));

function seletorDoPapel(papel: string): string {
  return `[${ATRIBUTO_ARTHENA}="${papel}"]`;
}

/** Camada fixa onde ficam os menus e os avisos. Uma só por página. */
function camadaDeMenus(): ShadowRoot {
  const existente = document.querySelector(seletorDoPapel(PAPEL_MENUS));
  if (existente instanceof HTMLElement && existente.shadowRoot !== null) {
    return existente.shadowRoot;
  }
  const { anfitriao, raiz } = criarAnfitriao(PAPEL_MENUS, ESTILO_ANFITRIAO_MENUS, ESTILO_COMPONENTES);
  (document.body ?? document.documentElement).appendChild(anfitriao);
  return raiz;
}

function fecharMenu(): void {
  if (menuAberto === null) {
    return;
  }
  menuAberto.elemento.remove();
  menuAberto = null;
}

/** Abre o menu junto da âncora. Clicar na mesma âncora de novo fecha o menu. */
function abrirMenu(elemento: HTMLElement, ancora: HTMLElement): void {
  const eraDaMesmaAncora = menuAberto?.ancora === ancora;
  fecharMenu();
  if (eraDaMesmaAncora) {
    return;
  }
  camadaDeMenus().appendChild(elemento);
  const caixa = elemento.getBoundingClientRect();
  const posicao = posicionarMenu(
    retanguloDe(ancora),
    { largura: caixa.width, altura: caixa.height },
    { largura: window.innerWidth, altura: window.innerHeight }
  );
  const ancoraCaixa = retanguloDe(ancora);
  elemento.style.left = `${posicao.x}px`;
  if (posicao.y < ancoraCaixa.y) {
    // Abre acima da âncora: prende a base ao botão, para o menu crescer para cima quando a lista carregar.
    elemento.style.top = 'auto';
    elemento.style.bottom = `${Math.max(8, window.innerHeight - ancoraCaixa.y + 8)}px`;
  } else {
    elemento.style.top = `${posicao.y}px`;
  }
  menuAberto = { elemento, ancora };
}

/** Aviso curto no canto da janela, para dizer o resultado de uma ação. */
function mostrarAviso(mensagem: string, erro: boolean): void {
  if (avisoAtual !== null) {
    window.clearTimeout(avisoAtual.relogio);
    avisoAtual.elemento.remove();
  }
  const elemento = criarElemento('div', {
    classe: erro ? 'toast erro' : 'toast',
    texto: mensagem,
    atributos: { role: erro ? 'alert' : 'status' },
  });
  camadaDeMenus().appendChild(elemento);
  const relogio = window.setTimeout(() => {
    elemento.remove();
    if (avisoAtual?.elemento === elemento) {
      avisoAtual = null;
    }
  }, DURACAO_AVISO_MS);
  avisoAtual = { elemento, relogio };
}

/** Resposta do processo principal a uma ação: { ok, mensagem } ou { ok: false, erro }. Formato inesperado vira aviso genérico. */
function lerResultado(dados: unknown): { ok: boolean; texto: string } {
  if (typeof dados === 'object' && dados !== null) {
    const registro = dados as Record<string, unknown>;
    const ok = registro.ok === true;
    const texto = ok ? registro.mensagem : registro.erro;
    if (typeof texto === 'string' && texto.trim() !== '') {
      return { ok, texto: texto.trim().slice(0, 240) };
    }
    return { ok, texto: ok ? 'Pronto.' : 'Não consegui concluir esta ação.' };
  }
  return { ok: false, texto: 'Não consegui concluir esta ação.' };
}

/** Envia a ação ao processo principal e mostra o resultado. A conversa usada é sempre a aberta agora. */
async function enviarAcao(acao: AcaoDaPagina): Promise<void> {
  const pedido = montarPedidoAcao({ acao, contato: lerTituloContato(), telefone: lerTelefoneContato() });
  if (pedido === null) {
    mostrarAviso('Não consegui montar o pedido.', true);
    return;
  }
  try {
    const resultado = lerResultado(await ipcRenderer.invoke(CANAIS_WHATSAPP.acaoDaPagina, pedido));
    mostrarAviso(resultado.texto, !resultado.ok);
  } catch {
    mostrarAviso('Não consegui falar com o Arthena Hub. Tente de novo.', true);
  }
}

function montarCabecalho(): HTMLElement {
  const { anfitriao, raiz } = criarAnfitriao(PAPEL_CABECALHO, ESTILO_ANFITRIAO_CABECALHO, ESTILO_COMPONENTES);
  const barra = criarElemento('div', { classe: 'barra-cabecalho' });
  // Sem ouvinte próprio: o clique é tratado pelo ouvinte do documento (aoClicarNoDocumento).
  // O botão Lembrar fica antes do Az. Os chips (etapa, falta e nota) são inseridos antes dele por atualizarChip.
  const lembrar = montarBotaoLembrar();
  lembrar.setAttribute(ATRIBUTO_ARTHENA, PAPEL_BOTAO_LEMBRAR);
  barra.appendChild(lembrar);
  const botao = montarBotaoMarca(ROTULO_BOTAO_CABECALHO, 'botao-marca', 'az-cabecalho');
  botao.setAttribute(ATRIBUTO_ARTHENA, PAPEL_BOTAO_CABECALHO);
  barra.appendChild(botao);
  raiz.appendChild(barra);
  return anfitriao;
}

/** Abre o menu de um botão do cabeçalho (Az ou Lembrar). Clicar de novo no mesmo botão fecha o menu (abrirMenu). */
function abrirMenuDeAcoes(botao: HTMLElement, itens: readonly ItemMenuAcoes[], rotulo: string): void {
  const menu = montarMenuAcoes(
    (acao) => {
      fecharMenu();
      void enviarAcao(acao);
    },
    itens,
    rotulo
  );
  abrirMenu(menu, botao);
}

/** Atualiza os chips da barra do cabeçalho: o da etapa do lead, o de falta de resposta e o da nota do contato. */
function atualizarChip(anfitriao: HTMLElement): void {
  const barra = anfitriao.shadowRoot?.querySelector('.barra-cabecalho');
  if (barra === null || barra === undefined) {
    return;
  }
  atualizarChipDaEtapa(barra);
  atualizarChipDeFalta(barra);
  atualizarChipDaNota(barra);
}

/** Mostra, esconde ou troca o chip com a etapa do lead. Fica no início da barra. */
function atualizarChipDaEtapa(barra: Element): void {
  const atual = barra.querySelector('.chip');
  const desejada = chipVisivel(estadoLead, lerTituloContato()) ? estadoLead.etapa : null;
  if (desejada === null) {
    atual?.remove();
    return;
  }
  if (atual !== null && atual.textContent === desejada) {
    return;
  }
  atual?.remove();
  barra.prepend(montarChip(desejada));
}

/**
 * Chip "Sem resposta há ..." da conversa aberta. Fica logo depois do chip da etapa, quando ele existe. O rótulo sai
 * da última mensagem da página: quando a última mensagem é sua, o chip some.
 */
function atualizarChipDeFalta(barra: Element): void {
  const rotulo = rotuloFaltaResposta(lerUltimaMensagemDaConversa(), new Date());
  const atual = barra.querySelector('.chip-falta');
  if (rotulo === null) {
    atual?.remove();
    return;
  }
  if (atual !== null && atual.textContent === rotulo) {
    return;
  }
  atual?.remove();
  const chip = montarChipFaltaResposta(rotulo);
  const etapa = barra.querySelector('.chip');
  if (etapa === null) {
    barra.prepend(chip);
  } else {
    etapa.after(chip);
  }
}

/**
 * Chip "Nota: ..." da conversa aberta, com a primeira linha da nota do contato. Fica depois do chip de falta (ou da etapa,
 * quando não há falta) e antes do botão Lembrar. Some quando a conversa aberta não é a do contato da nota.
 */
function atualizarChipDaNota(barra: Element): void {
  const atual = barra.querySelector('.chip-nota');
  const { previa, linha } = notaRapida;
  if (previa === null || linha === null || !chipNotaVisivel(notaRapida, lerTituloContato())) {
    atual?.remove();
    return;
  }
  const texto = `Nota: ${previa}`;
  if (atual !== null && atual.textContent === texto && atual.getAttribute('title') === linha) {
    return;
  }
  atual?.remove();
  const chip = montarChipNota(previa, linha);
  chip.setAttribute(ATRIBUTO_ARTHENA, PAPEL_CHIP_NOTA);
  const anterior = barra.querySelector('.chip-falta') ?? barra.querySelector('.chip');
  if (anterior === null) {
    barra.prepend(chip);
  } else {
    anterior.after(chip);
  }
}

/** Atualiza os chips do cabeçalho da conversa aberta. Sem cabeçalho na página, não faz nada. */
function atualizarChipsDaPagina(): void {
  const anfitriao = document.querySelector(seletorDoPapel(PAPEL_CABECALHO));
  if (anfitriao instanceof HTMLElement) {
    atualizarChip(anfitriao);
  }
}

function montarCaixa(): HTMLElement {
  const { anfitriao, raiz } = criarAnfitriao(PAPEL_CAIXA, ESTILO_ANFITRIAO_CAIXA, ESTILO_COMPONENTES);
  const botao = montarBotaoMarca(ROTULO_BOTAO_RESPOSTAS, 'botao-caixa', 'az-caixa');
  // Sem ouvinte próprio: o clique é tratado pelo ouvinte do documento (aoClicarNoDocumento).
  botao.setAttribute(ATRIBUTO_ARTHENA, PAPEL_BOTAO_CAIXA);
  raiz.appendChild(botao);
  return anfitriao;
}

/**
 * Botão do cabeçalho (Az ou Lembrar), da caixa ou o chip da nota que o clique alcançou, achado pelo atributo data-arthena
 * do próprio elemento. Null se o clique não foi em um deles.
 */
function botaoAzDoClique(evento: Event): HTMLElement | null {
  for (const no of evento.composedPath()) {
    if (no instanceof HTMLElement) {
      const papel = no.getAttribute(ATRIBUTO_ARTHENA);
      if (
        papel === PAPEL_BOTAO_CABECALHO ||
        papel === PAPEL_BOTAO_LEMBRAR ||
        papel === PAPEL_BOTAO_CAIXA ||
        papel === PAPEL_CHIP_NOTA
      ) {
        return no;
      }
    }
  }
  return null;
}

/** Botão da caixa na página agora. Null se a injeção ainda não o montou. */
function botaoDaCaixaNaPagina(): HTMLElement | null {
  const anfitriao = document.querySelector(seletorDoPapel(PAPEL_CAIXA));
  const botao =
    anfitriao instanceof HTMLElement ? anfitriao.shadowRoot?.querySelector(seletorDoPapel(PAPEL_BOTAO_CAIXA)) : null;
  return botao instanceof HTMLElement ? botao : null;
}

/** O que está sob o centro do botão, só com tag e data-testid. Mostra se é o próprio botão ou algo por cima dele. */
function descreverCentroDoBotao(botao: HTMLElement): { tag: string; testid: string | null; eOBotao: boolean } | null {
  const area = botao.getBoundingClientRect();
  const sob = document.elementFromPoint(area.left + area.width / 2, area.top + area.height / 2);
  if (sob === null) {
    return null;
  }
  const raiz = botao.getRootNode();
  const anfitriao = raiz instanceof ShadowRoot ? raiz.host : null;
  return { tag: sob.tagName, testid: sob.getAttribute('data-testid'), eOBotao: sob === botao || sob === anfitriao };
}

/** Intervalo mínimo entre dois avisos de clique que caiu por cima do botão da caixa (só servem ao diagnóstico). */
const INTERVALO_AVISO_CLIQUE_POR_CIMA_MS = 60_000;
let ultimoAvisoDeCliquePorCima = Number.NEGATIVE_INFINITY;

/** Avisa o processo principal do clique no botão da caixa. Com cliqueNoBotao falso, só grava o diagnóstico. */
function avisarCliqueDaCaixa(botao: HTMLElement, cliqueNoBotao: boolean): void {
  ipcRenderer.send(CANAIS_WHATSAPP.abrirRespostas, {
    tipo: 'clique',
    cliqueNoBotao,
    ...retanguloDe(botao),
    centro: descreverCentroDoBotao(botao),
  });
}

/**
 * Clique na página. Um só ouvinte no documento, na fase de captura: acha o botão Az pelo atributo que a Arthena Hub
 * põe nele, então não depende de o botão ser o mesmo elemento depois de uma re-renderização.
 * Clique que não chegou ao botão da caixa, mas caiu dentro da área dele, quer dizer que algo está por cima: vai ao diagnóstico.
 */
function aoClicarNoDocumento(evento: MouseEvent): void {
  // Clique criado por script (da própria página ou de extensão) não abre menu nem conta para o diagnóstico.
  if (!evento.isTrusted) {
    return;
  }
  try {
    const botao = botaoAzDoClique(evento);
    if (botao !== null) {
      evento.stopPropagation();
      const papel = botao.getAttribute(ATRIBUTO_ARTHENA);
      if (papel === PAPEL_BOTAO_CABECALHO) {
        abrirMenuDeAcoes(botao, ITENS_CABECALHO, ROTULO_MENU_CABECALHO);
      } else if (papel === PAPEL_BOTAO_LEMBRAR) {
        abrirMenuDeAcoes(botao, ITENS_LEMBRAR, ROTULO_BOTAO_LEMBRAR);
      } else if (papel === PAPEL_CHIP_NOTA) {
        // Só abre a aba Notas no painel. A nota nunca vai para a caixa de mensagem.
        void enviarAcao('abrir-nota');
      } else {
        // O menu é nativo e abre no processo principal, junto do botão. A página só informa onde o botão está.
        avisarCliqueDaCaixa(botao, true);
      }
      return;
    }
    if (evento.composedPath().some((no) => no instanceof HTMLElement && no.hasAttribute(ATRIBUTO_ARTHENA))) {
      // Clique em algo da própria Arthena Hub (menu, aviso ou anfitrião): não é um clique por cima do botão.
      return;
    }
    const caixa = botaoDaCaixaNaPagina();
    if (caixa !== null) {
      const area = retanguloDe(caixa);
      const dentro =
        evento.clientX >= area.x &&
        evento.clientX <= area.x + area.largura &&
        evento.clientY >= area.y &&
        evento.clientY <= area.y + area.altura;
      // Só diagnóstico: no máximo um aviso por minuto, para não gravar no disco a cada clique perto do botão.
      const agora = Date.now();
      if (dentro && agora - ultimoAvisoDeCliquePorCima >= INTERVALO_AVISO_CLIQUE_POR_CIMA_MS) {
        ultimoAvisoDeCliquePorCima = agora;
        avisarCliqueDaCaixa(caixa, false);
      }
    }
  } catch {
    // Clique que a página não conseguiu ler: nada a fazer.
  }
}

/** Elementos da página sem contar os que a Arthena Hub injetou. */
function filhosDaPagina(elemento: Element): Element[] {
  return Array.from(elemento.children).filter((filho) => !filho.hasAttribute(ATRIBUTO_ARTHENA));
}

/**
 * Bloco da caixa de texto que divide a linha com os outros botões do rodapé (anexo, microfone). Sobe a partir
 * da caixa até a linha que tem 3 ou mais blocos. Sem ícone de emoji, figurinha ou anexo na linha, o botão de
 * respostas entra antes deste bloco.
 */
function blocoDaCaixa(caixa: HTMLElement): HTMLElement {
  let bloco: HTMLElement = caixa;
  while (bloco.parentElement !== null) {
    const pai: HTMLElement = bloco.parentElement;
    if (pai.tagName === 'FOOTER' || filhosDaPagina(pai).length >= 3) {
      break;
    }
    bloco = pai;
  }
  return bloco;
}

/**
 * Filho direto da linha de botões do rodapé que contém o primeiro ícone de emoji, figurinha ou anexo. O ícone
 * fica dentro de um botão, então sobe a partir dele até o nó que está direto na linha. Null sem esses ícones.
 */
function filhoDaBarraDoRodape(linha: HTMLElement): Element | null {
  let no: Element | null = linha.querySelector(SELETORES.barraDoRodape.join(', '));
  while (no !== null && no.parentElement !== linha) {
    no = no.parentElement;
  }
  return no;
}

/**
 * Anfitriões de um papel, separados em: os que ainda têm o botão dentro (completos) e os que perderam o botão
 * (sobras). Quem chama tira as sobras da página e, se faltar um anfitrião completo, cria outro.
 */
function anfitrioesComBotao(papel: string, papelBotao: string): { completos: HTMLElement[]; sobras: HTMLElement[] } {
  const achados = elementosDe(document, seletorDoPapel(papel)).filter(
    (elemento): elemento is HTMLElement => elemento instanceof HTMLElement
  );
  const completos = achados.filter(
    (anfitriao) => anfitriao.shadowRoot?.querySelector(seletorDoPapel(papelBotao)) != null
  );
  return { completos, sobras: achados.filter((anfitriao) => !completos.includes(anfitriao)) };
}

/** Garante um único botão de cada tipo, no lugar certo. Roda a cada rodada de mudanças da página. */
function reinjetar(): void {
  sincronizarModoVertical();
  try {
    const contato = lerTituloContato();
    if (contato !== contatoDaUltimaPassada) {
      contatoDaUltimaPassada = contato;
      fecharMenu();
    }
    const cabecalho = primeiroElemento([SELETORES.cabecalhoConversa]);
    const doCabecalho = anfitrioesComBotao(PAPEL_CABECALHO, PAPEL_BOTAO_CABECALHO);
    // Anfitrião sem o botão dentro é sobra: sai da página, e a passada cria outro se faltar.
    for (const sobra of doCabecalho.sobras) {
      sobra.remove();
    }
    if (cabecalho === null) {
      ausencias.ausente('cabecalhoConversa');
      for (const sobra of doCabecalho.completos) {
        sobra.remove();
      }
    } else {
      ausencias.presente('cabecalhoConversa');
      const anfitriao = garantirUnica(doCabecalho.completos, montarCabecalho, (sobra) => sobra.remove());
      if (anfitriao.parentElement !== cabecalho) {
        cabecalho.appendChild(anfitriao);
      }
      atualizarChip(anfitriao);
    }

    const caixa = primeiroElemento(SELETORES.caixaDeTexto);
    const daCaixa = anfitrioesComBotao(PAPEL_CAIXA, PAPEL_BOTAO_CAIXA);
    for (const sobra of daCaixa.sobras) {
      sobra.remove();
    }
    if (!(caixa instanceof HTMLElement)) {
      ausencias.ausente('caixaDeTexto');
      for (const sobra of daCaixa.completos) {
        sobra.remove();
      }
    } else {
      ausencias.presente('caixaDeTexto');
      const anfitriao = garantirUnica(daCaixa.completos, montarCaixa, (sobra) => sobra.remove());
      const bloco = blocoDaCaixa(caixa);
      const pai = bloco.parentElement;
      if (pai !== null) {
        // Na barra de botões do rodapé, antes do primeiro ícone de emoji, figurinha ou anexo.
        // Sem esses ícones, entra antes do bloco da caixa, como antes.
        const antesDe = filhoDaBarraDoRodape(pai) ?? bloco;
        if (anfitriao.parentElement !== pai || anfitriao.nextElementSibling !== antesDe) {
          pai.insertBefore(anfitriao, antesDe);
        }
      }
    }
    // Contador da caixa: acompanha a caixa atual (também quando a conversa troca a caixa) e recalcula o chip.
    atualizarContadorTexto();
  } catch {
    // A página mudou de estrutura no meio da passada. A próxima mudança tenta de novo.
  }
}

/** Seleção de texto da página, para o menu da mensagem usar o trecho selecionado. */
function selecaoDaPagina(mensagem: Element | null): { texto: string; dentroDaMensagem: boolean } {
  const selecao = window.getSelection();
  const texto = selecao?.toString() ?? '';
  const ancora = selecao?.anchorNode ?? null;
  return { texto, dentroDaMensagem: mensagem !== null && ancora !== null && mensagem.contains(ancora) };
}

function nosDaLista(): ReturnType<typeof adaptarElemento>[] {
  return coletarElementos(SELETORES.linhaDaLista).map(adaptarElemento);
}

/** Botão direito: guarda a linha ou a mensagem sob o cursor para o menu do app agir sobre ela. */
function aoBotaoDireito(evento: MouseEvent): void {
  try {
    if (evento.composedPath().some((no) => no instanceof HTMLElement && no.hasAttribute(ATRIBUTO_ARTHENA))) {
      return;
    }
    const ponto = { x: evento.clientX, y: evento.clientY };
    const alvo = evento.target instanceof Element ? evento.target : null;
    if (alvo !== null && alvo.closest(SELETORES.listaDeConversas) !== null) {
      const linha = linhaMaisProxima(ponto, nosDaLista());
      const dados = linha === null ? null : montarLinhaSobCursor(linha, ponto, SELETORES_LINHA);
      if (dados !== null) {
        ipcRenderer.send(CANAIS_WHATSAPP.linhaSobCursor, dados);
      }
      return;
    }
    const bloco = alvo?.closest(SELETORES.blocoDeMensagem.join(',')) ?? null;
    const dados = montarMensagemSobCursor(
      alvo === null ? null : adaptarElemento(alvo),
      ponto,
      selecaoDaPagina(bloco),
      SELETORES_MENSAGEM
    );
    if (dados !== null) {
      ipcRenderer.send(CANAIS_WHATSAPP.mensagemSobCursor, dados);
    }
  } catch {
    // Leitura falhou: o menu abre sem as ações da linha ou da mensagem.
  }
}

/** Abre a conversa de uma linha da lista (clique de abrir conversa, o mesmo que a pessoa faria). */
function abrirLinha(pedido: PedidoAbrirLinha): void {
  const nomeBuscado = pedido.nome === null ? null : chaveDeComparacao(pedido.nome);
  for (const elemento of coletarElementos(SELETORES.linhaDaLista)) {
    const no = adaptarElemento(elemento);
    const mesmoTelefone = pedido.telefone !== null && telefoneDaLinha(no, SELETORES_LINHA) === pedido.telefone;
    const titulo = tituloDaLinha(no, SELETORES.tituloDaLinha);
    const mesmoNome = nomeBuscado !== null && titulo !== null && chaveDeComparacao(titulo) === nomeBuscado;
    if ((mesmoTelefone || mesmoNome) && elemento instanceof HTMLElement) {
      elemento.click();
      return;
    }
  }
}

function aoDocumentoPronto(executar: () => void): void {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', executar, { once: true });
    return;
  }
  executar();
}

/** Liga tudo. Chamado uma vez pelo preload da página do WhatsApp. */
export function iniciarInjecao(): void {
  // Modo app (janela estreita): a página marca as colunas e a tela que está na frente.
  iniciarModoVertical(() => {
    sincronizarModoVertical();
  });
  // Aviso curto vindo do processo principal (por exemplo, "Copiado." depois de copiar uma imagem).
  ipcRenderer.on(CANAIS_WHATSAPP.aviso, (_evento, dados: unknown) => {
    const resultado = lerResultado(dados);
    mostrarAviso(resultado.texto, !resultado.ok);
  });
  ipcRenderer.on(CANAIS_WHATSAPP.estadoLead, (_evento, dados: unknown) => {
    estadoLead = validarEstadoLead(dados);
    atualizarChipsDaPagina();
  });
  ipcRenderer.on(CANAIS_WHATSAPP.notaRapida, (_evento, dados: unknown) => {
    notaRapida = validarEstadoNota(dados);
    atualizarChipsDaPagina();
  });
  ipcRenderer.on(CANAIS_WHATSAPP.abrirLinha, (_evento, dados: unknown) => {
    const pedido = validarAbrirLinha(dados);
    if (pedido !== null) {
      abrirLinha(pedido);
    }
  });

  aoDocumentoPronto(() => {
    const raiz = document.body ?? document.documentElement;
    const debounce = criarDebounce(reinjetar, {
      atrasoMs: ATRASO_REINJECAO_MS,
      tetoMs: TETO_REINJECAO_MS,
      relogio: relogioDaPagina,
    });
    // Mudanças feitas pela própria faixa de fotos não pedem nova passada: a faixa já se atualiza sozinha.
    new MutationObserver((mutacoes) => {
      if (mutacoes.some((mutacao) => !noDaFaixa(mutacao.target))) debounce.acionar();
    }).observe(raiz, { childList: true, subtree: true });
    // O tempo passa sem mudança na página: o chip de falta de resposta é recalculado a cada minuto.
    // Página escondida não precisa redesenhar o chip: ele é recalculado assim que ela aparece de novo.
    window.setInterval(() => {
      if (!document.hidden) atualizarChipsDaPagina();
    }, INTERVALO_FALTA_RESPOSTA_MS);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) atualizarChipsDaPagina();
    });
    document.addEventListener('contextmenu', aoBotaoDireito, true);
    document.addEventListener('click', aoClicarNoDocumento, true);
    document.addEventListener(
      'mousedown',
      (evento) => {
        if (menuAberto === null) {
          return;
        }
        const dentro = evento.composedPath().some((no) => no === menuAberto?.elemento || no === menuAberto?.ancora);
        if (!dentro) {
          fecharMenu();
        }
      },
      true
    );
    // Esc na captura: fecha o menu antes de o WhatsApp tratar a tecla (e fechar a conversa, por exemplo).
    document.addEventListener(
      'keydown',
      (evento) => {
        if (evento.key === 'Escape' && menuAberto !== null) {
          evento.stopPropagation();
          fecharMenu();
        }
      },
      true
    );
    // A posição do menu foi calculada para o tamanho anterior da janela.
    window.addEventListener('resize', fecharMenu);
    iniciarContadorTexto(camadaDeMenus);
    reinjetar();
  });
}
