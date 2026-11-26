import {
  app,
  clipboard,
  dialog,
  Menu,
  ClipboardItem,
  Notification,
  nativeImage,
  shell,
  type BaseWindow,
  type MenuItemConstructorOptions,
  type MessageBoxOptions,
  type MessageBoxReturnValue,
  type WebContents,
} from 'electron';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CANAIS } from '../core/canais';
import { linkSeguroDoLead, motivoDoLeadIndisponivel } from '../core/crm';
import { descreverErro } from '../core/erros';
import { NOME_APP } from '../core/marca';
import type {
  AcaoDaPagina,
  RespostaPronta,
  ColunaCrm,
  ContaId,
  LeadCrm,
  LeadDaConversa,
  LinhaSobCursor,
  MensagemSobCursor,
  PedidoMenuCrm,
} from '../core/tipos';
import type { RegistroSobCursor, ServicoAcoesPagina } from './acoes-pagina';
import type { ServicoCrm } from './crm-servico';
import {
  MENSAGEM_FALHA_AO_SALVAR,
  MENSAGEM_SEM_CONVERSA,
  MENSAGEM_SEM_MENSAGENS,
  conteudoDaConversa,
  nomeDoArquivoDaConversa,
  type LeituraDaConversa,
} from './menu-exportar-conversa';
import { montarItensDeRespostas, posicaoDoCliqueNaJanela } from './menu-respostas';
import {
  AVISO_COPIADO,
  AVISO_IMAGEM_SALVA,
  MENSAGEM_FALHA_COPIAR_IMAGEM,
  MENSAGEM_FALHA_SALVAR_IMAGEM,
  ROTULO_COPIAR_IMAGEM,
  ROTULO_COPIAR_MENSAGEM,
  ROTULO_SALVAR_IMAGEM,
  decodificarDataUrl,
  extensaoDaImagem,
  nomeDaImagem,
  scriptLerImagem,
  tipoDeImagem,
} from './menu-imagem';

/** Tempo máximo que o menu espera a consulta do CRM. Passado disso, o menu abre sem as ações do lead. */
const TEMPO_LIMITE_CONSULTA_MS = 4000;
/** Por quanto tempo as colunas do funil ficam guardadas por conta, para o submenu abrir na hora. */
const VALIDADE_COLUNAS_MS = 120_000;

/** Espera, em milissegundos, para a página entregar a linha ou a mensagem sob o cursor antes de montar o menu. */
const ESPERA_DADOS_DA_PAGINA_MS = 40;

export interface DepsMenuContexto {
  crm: ServicoCrm;
  /** Respostas prontas da conta, para o submenu "Respostas rápidas". */
  respostas: () => Promise<RespostaPronta[]>;
  /** Insere a resposta na caixa da conversa aberta, sem enviar. O índice (posição no menu) vai só para o diagnóstico do Az. */
  inserirResposta: (contaId: ContaId, resposta: RespostaPronta, indice: number) => Promise<void>;
  /** Abre a aba Respostas do painel ("Gerenciar respostas…"). */
  abrirRespostas: () => void;
  /** Serviço das ações da página. Função porque ele é criado depois das janelas. */
  acoes: () => ServicoAcoesPagina | null;
  registro: RegistroSobCursor;
  abrirPainelCrm: (pedido: PedidoMenuCrm) => void;
  /** Abre no painel a escolha do projeto do Nexus para o número (conta sem projeto). */
  abrirProjeto?: (contaId: ContaId) => void;
  abrirExterno: (url: string) => void;
  /** Janela principal, dona do diálogo da tradução. Null quando ela não existe mais. */
  janelaPrincipal: () => BaseWindow | null;
  /** Lê a conversa aberta para exportar em texto: contato (null sem conversa aberta) e mensagens carregadas. Só lê a página. */
  lerConversa: (contaId: ContaId) => Promise<LeituraDaConversa>;
  /**
   * Janela e canto da vista da conta, para abrir o menu no lugar do clique. A janela é uma BaseWindow:
   * sem ela o Menu.popup não sabe onde abrir. Null quando a vista não existe mais.
   */
  ondeAbrir: (contaId: ContaId) => { janela: BaseWindow; canto: { x: number; y: number } } | null;
}

type ResultadoColunas = { ok: true; colunas: ColunaCrm[] } | { ok: false };

/** Páginas que já têm o listener do menu. Cada página recebe o listener uma vez só. */
const comMenu = new WeakSet<WebContents>();
const colunasPorConta = new Map<ContaId, { guardadoEm: number; colunas: ColunaCrm[] }>();

/** Rejeita se a promessa não terminar dentro do tempo limite. */
function comLimite<T>(promessa: Promise<T>): Promise<T> {
  return new Promise<T>((resolver, rejeitar) => {
    const relogio = setTimeout(() => rejeitar(new Error('Tempo esgotado.')), TEMPO_LIMITE_CONSULTA_MS);
    promessa.then(
      (valor) => {
        clearTimeout(relogio);
        resolver(valor);
      },
      (erro: unknown) => {
        clearTimeout(relogio);
        rejeitar(erro);
      }
    );
  });
}

const CONSULTA_SEM_RESPOSTA: LeadDaConversa = {
  situacao: 'erro',
  mensagem: 'A consulta ao CRM demorou demais.',
  telefone: null,
  lead: null,
};

async function consultarLead(crm: ServicoCrm, contaId: ContaId): Promise<LeadDaConversa> {
  try {
    return await comLimite(crm.leadDaConversa(contaId));
  } catch {
    return CONSULTA_SEM_RESPOSTA;
  }
}

/** Colunas do funil da conta. Guardadas por um tempo, para o submenu não esperar a rede a cada clique. */
async function consultarColunas(crm: ServicoCrm, contaId: ContaId): Promise<ResultadoColunas> {
  const guardadas = colunasPorConta.get(contaId);
  if (guardadas !== undefined && Date.now() - guardadas.guardadoEm < VALIDADE_COLUNAS_MS) {
    return { ok: true, colunas: guardadas.colunas };
  }
  try {
    const colunas = await comLimite(crm.colunas(contaId));
    colunasPorConta.set(contaId, { guardadoEm: Date.now(), colunas });
    return { ok: true, colunas };
  } catch {
    return { ok: false };
  }
}

/** Submenu "Mover lead no Nexus": uma opção por coluna do funil. A coluna atual aparece marcada e desabilitada. */
function submenuDeColunas(
  lead: LeadCrm,
  contaId: ContaId,
  deps: DepsMenuContexto,
  colunas: ResultadoColunas
): MenuItemConstructorOptions[] {
  if (!colunas.ok) {
    return [{ label: 'Não consegui carregar as colunas do funil', enabled: false }];
  }
  if (colunas.colunas.length === 0) {
    return [{ label: 'O funil do projeto não tem colunas', enabled: false }];
  }
  return colunas.colunas.map((coluna) => {
    const atual = coluna.id === lead.colunaId;
    return {
      label: atual ? `${coluna.nome} (atual)` : coluna.nome,
      enabled: !atual,
      click: () =>
        deps.abrirPainelCrm({
          tipo: 'mover',
          contaId,
          leadId: lead.id,
          leadNome: lead.nome,
          // Em "mover", a coluna é o destino escolhido. Ver PedidoMenuCrm.
          colunaId: coluna.id,
          colunaNome: coluna.nome,
        }),
    };
  });
}

/** Dependências do menu de respostas prontas: a lista, a inserção na caixa e a abertura da aba Respostas. */
export type DepsTextosProntos = Pick<DepsMenuContexto, 'respostas' | 'inserirResposta' | 'abrirRespostas'>;

/**
 * Itens das respostas prontas da conta, iguais no botão Az e no submenu "Respostas rápidas". Se a leitura falhar,
 * um item desabilitado com o motivo.
 */
export async function itensDeRespostas(contaId: ContaId, deps: DepsTextosProntos): Promise<MenuItemConstructorOptions[]> {
  let respostas: RespostaPronta[];
  try {
    respostas = await comLimite(deps.respostas());
  } catch {
    return [{ label: 'Não consegui carregar as respostas prontas', enabled: false }];
  }
  return montarItensDeRespostas(respostas).map((item): MenuItemConstructorOptions => {
    switch (item.tipo) {
      case 'resposta':
        return {
          label: item.rotulo,
          click: () => {
            // Nunca envia: o texto só entra na caixa. O envio é um clique da pessoa.
            deps.inserirResposta(contaId, item.resposta, item.indice).catch(() => {
              avisarNoSistema('Não consegui colocar o texto na caixa. Abra uma conversa no WhatsApp e tente de novo.');
            });
          },
        };
      case 'aviso':
        return { label: item.rotulo, enabled: false };
      case 'separador':
        return { type: 'separator' };
      case 'gerenciar':
        return { label: item.rotulo, click: () => deps.abrirRespostas() };
    }
  });
}

/** Itens de ação quando a conversa tem lead. Nota e etiqueta levam a coluna atual do lead, como contexto. */
function itensDoLead(
  lead: LeadCrm,
  contaId: ContaId,
  deps: DepsMenuContexto,
  colunas: ResultadoColunas
): MenuItemConstructorOptions[] {
  const editar = () =>
    deps.abrirPainelCrm({
      tipo: 'editar',
      contaId,
      leadId: lead.id,
      leadNome: lead.nome,
      colunaId: lead.colunaId,
      colunaNome: lead.colunaNome,
    });
  const pedir = (tipo: 'nota' | 'etiqueta') => () =>
    deps.abrirPainelCrm({
      tipo,
      contaId,
      leadId: lead.id,
      leadNome: lead.nome,
      colunaId: lead.colunaId,
      colunaNome: lead.colunaNome,
    });
  const link = linkSeguroDoLead(lead.url);
  return [
    { label: 'Editar lead', click: editar },
    { label: 'Mover lead no Nexus', submenu: submenuDeColunas(lead, contaId, deps, colunas) },
    { label: 'Adicionar nota ao lead', click: pedir('nota') },
    { label: 'Categoria do lead (cliente, potencial cliente…)', click: pedir('etiqueta') },
    {
      label: link === null ? 'Abrir lead no Nexus (Este CRM não tem link para o lead)' : 'Abrir lead no Nexus',
      enabled: link !== null,
      click: () => {
        if (link !== null) {
          deps.abrirExterno(link);
        }
      },
    },
    // Confirmação e desfazer ficam no painel: o pedido só abre a pergunta.
    {
      label: 'Desvincular este contato do lead',
      click: () =>
        deps.abrirPainelCrm({
          tipo: 'desvincular',
          contaId,
          leadId: lead.id,
          leadNome: lead.nome,
          colunaId: null,
          colunaNome: null,
        }),
    },
  ];
}

/** Itens desabilitados, com o motivo no rótulo, quando a conversa não tem lead. Sem projeto, oferece escolher o projeto. */
function itensSemLead(motivo: string, escolherProjeto: (() => void) | null): MenuItemConstructorOptions[] {
  return [
    { label: `Mover lead no Nexus (${motivo})`, enabled: false },
    { label: `Adicionar nota ao lead (${motivo})`, enabled: false },
    { label: `Categoria do lead (${motivo})`, enabled: false },
    { label: `Abrir lead no Nexus (${motivo})`, enabled: false },
    ...(escolherProjeto === null ? [] : [{ label: 'Escolher o projeto do Nexus para este número', click: escolherProjeto }]),
  ];
}

function avisarNoSistema(mensagem: string): void {
  if (Notification.isSupported()) {
    new Notification({ title: NOME_APP, body: mensagem }).show();
  }
}

/** Roda uma ação do serviço e conta o resultado. Falha aparece em diálogo; sucesso, em aviso curto. */
async function executarAcao(
  servico: ServicoAcoesPagina,
  contaId: ContaId,
  pedido: { acao: AcaoDaPagina; contato?: string | null; telefone?: string | null; texto?: string },
  avisarSucesso: boolean
): Promise<void> {
  const resultado = await servico.tratar(pedido, contaId);
  if (!resultado.ok) {
    dialog.showErrorBox(NOME_APP, resultado.erro);
  } else if (avisarSucesso) {
    avisarNoSistema(resultado.mensagem);
  }
}

/** Itens para uma linha da lista de conversas: abre a conversa da linha e age sobre ela. */
function itensDaLinha(servico: ServicoAcoesPagina, contaId: ContaId, linha: LinhaSobCursor): MenuItemConstructorOptions[] {
  const sobreALinha =
    (acao: AcaoDaPagina): (() => void) =>
    () => {
      void (async () => {
        const abriu = await servico.abrirConversaDaLinha(contaId, linha);
        if (!abriu) {
          dialog.showErrorBox(NOME_APP, `Não consegui abrir a conversa de ${linha.nome}. Abra-a e tente de novo.`);
          return;
        }
        await executarAcao(servico, contaId, { acao, contato: linha.nome, telefone: linha.telefone }, false);
      })();
    };
  return [
    { label: `Contato: ${linha.nome}`, enabled: false },
    { type: 'separator' },
    { label: 'Mover no Kanban', click: sobreALinha('mover-lead') },
    { label: 'Categoria do contato (cliente, potencial cliente…)', click: sobreALinha('etiquetar-lead') },
    { label: 'Nota no CRM', click: sobreALinha('nota-lead') },
    { label: 'Lembrete de retorno', click: sobreALinha('lembrete-retorno') },
    { label: 'Abrir no Nexus', click: sobreALinha('ver-lead') },
  ];
}

/** Itens para uma mensagem da conversa aberta: guardam a mensagem (ou o trecho selecionado). */
function itensDaMensagem(servico: ServicoAcoesPagina, contaId: ContaId, mensagem: MensagemSobCursor): MenuItemConstructorOptions[] {
  const comTexto = mensagem.texto.trim() !== '';
  const sobreAMensagem = (acao: AcaoDaPagina): (() => void) => () => {
    void executarAcao(servico, contaId, { acao, texto: mensagem.texto }, true);
  };
  return [
    { label: 'Salvar como resposta pronta', enabled: comTexto, click: sobreAMensagem('salvar-resposta') },
    { label: 'Adicionar às notas do contato', enabled: comTexto, click: sobreAMensagem('nota-trecho') },
  ];
}

/** Caixa de mensagem presa à janela principal. Sem janela (já fechada), abre sem janela. */
function caixaDeMensagem(janela: BaseWindow | null, opcoes: MessageBoxOptions): Promise<MessageBoxReturnValue> {
  return janela === null || janela.isDestroyed() ? dialog.showMessageBox(opcoes) : dialog.showMessageBox(janela, opcoes);
}

/** Caixa de salvar arquivo presa à janela principal. Sem janela (já fechada), abre sem janela. */
function caixaDeSalvar(janela: BaseWindow | null, opcoes: Electron.SaveDialogOptions): Promise<Electron.SaveDialogReturnValue> {
  return janela === null || janela.isDestroyed() ? dialog.showSaveDialog(opcoes) : dialog.showSaveDialog(janela, opcoes);
}

/** Caixa de aviso da exportação, com um botão "Fechar". Use 'info' para conversa ausente ou sem mensagens, e 'error' para falhas. */
function avisarExportacao(janela: BaseWindow | null, tipo: 'info' | 'error', mensagem: string): Promise<MessageBoxReturnValue> {
  return caixaDeMensagem(janela, { type: tipo, title: 'Exportar conversa', message: mensagem, buttons: ['Fechar'], noLink: true });
}

/**
 * Exporta a conversa aberta para um .txt: lê a página, pergunta onde salvar, grava e oferece abrir a pasta.
 * Só lê a página: nada é enviado ao WhatsApp.
 */
async function exportarConversaEMostrar(contaId: ContaId, deps: DepsMenuContexto): Promise<void> {
  const janela = deps.janelaPrincipal();
  let leitura: LeituraDaConversa;
  try {
    leitura = await deps.lerConversa(contaId);
  } catch (erro) {
    await avisarExportacao(janela, 'error', descreverErro(erro).erro);
    return;
  }
  const { contato, mensagens } = leitura;
  if (contato === null) {
    await avisarExportacao(janela, 'info', MENSAGEM_SEM_CONVERSA);
    return;
  }
  if (mensagens.length === 0) {
    await avisarExportacao(janela, 'info', MENSAGEM_SEM_MENSAGENS);
    return;
  }
  const exportadaEm = new Date();
  const escolha = await caixaDeSalvar(janela, {
    title: 'Exportar conversa',
    defaultPath: join(app.getPath('downloads'), nomeDoArquivoDaConversa(contato, exportadaEm)),
    filters: [{ name: 'Arquivo de texto', extensions: ['txt'] }],
  });
  if (escolha.canceled || escolha.filePath === '') {
    return;
  }
  try {
    await writeFile(escolha.filePath, conteudoDaConversa({ contato, mensagens, exportadaEm }), 'utf8');
  } catch {
    await avisarExportacao(janela, 'error', MENSAGEM_FALHA_AO_SALVAR);
    return;
  }
  const escolhaAberta = await caixaDeMensagem(janela, {
    type: 'info',
    title: 'Exportar conversa',
    message: `Conversa salva em ${escolha.filePath}`,
    buttons: ['Abrir pasta', 'Fechar'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (escolhaAberta.response === 0) {
    shell.showItemInFolder(escolha.filePath);
  }
}

/** Aviso curto na página do WhatsApp (o mesmo toast do botão Az). Com a página fechada, não faz nada. */
function avisarNaPagina(conteudo: WebContents, aviso: { ok: true; mensagem: string } | { ok: false; erro: string }): void {
  if (!conteudo.isDestroyed()) {
    conteudo.send(CANAIS.whatsapp.aviso, aviso);
  }
}

/** Lê a imagem sob o ponto, na página, como data URL. Null quando a página não deixa ou não há imagem ali. */
async function lerImagemNaPagina(conteudo: WebContents, ponto: { x: number; y: number }): Promise<string | null> {
  try {
    const resultado: unknown = await comLimite(conteudo.executeJavaScript(scriptLerImagem(ponto.x, ponto.y), true));
    return typeof resultado === 'string' && resultado.startsWith('data:') ? resultado : null;
  } catch {
    return null;
  }
}

/**
 * Bytes da imagem sob o botão direito. Imagem de endereço http(s) é baixada pela sessão da conta (com os cookies dela);
 * o restante, como blob e canvas, é lido da página.
 */
async function bytesDaImagem(
  conteudo: WebContents,
  parametros: Electron.ContextMenuParams
): Promise<{ bytes: Buffer; mime: string } | null> {
  if (parametros.mediaType === 'image' && /^https?:\/\//i.test(parametros.srcURL)) {
    try {
      const resposta = await conteudo.session.fetch(parametros.srcURL);
      if (resposta.ok) {
        return { bytes: Buffer.from(await resposta.arrayBuffer()), mime: resposta.headers.get('content-type') ?? '' };
      }
    } catch {
      // Sem resposta pela rede: segue para o que a página mostra.
    }
  }
  const dataUrl = await lerImagemNaPagina(conteudo, parametros);
  return dataUrl === null ? null : decodificarDataUrl(dataUrl);
}

/**
 * Copia a imagem sob o botão direito. Imagem <img>: a cópia nativa da própria imagem (copyImageAt). Canvas: a imagem
 * lida da página, posta na área de transferência.
 */
async function copiarImagem(conteudo: WebContents, parametros: Electron.ContextMenuParams): Promise<void> {
  if (parametros.mediaType === 'image') {
    conteudo.copyImageAt(parametros.x, parametros.y);
    avisarNaPagina(conteudo, { ok: true, mensagem: AVISO_COPIADO });
    return;
  }
  const dataUrl = await lerImagemNaPagina(conteudo, parametros);
  const imagem = dataUrl === null ? null : nativeImage.createFromDataURL(dataUrl);
  if (imagem === null || imagem.isEmpty()) {
    avisarNaPagina(conteudo, { ok: false, erro: MENSAGEM_FALHA_COPIAR_IMAGEM });
    return;
  }
  // Electron 44 não tem writeImage: a imagem vai como PNG, num ClipboardItem.
  await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(imagem.toPNG())], { type: 'image/png' }) })]);
  avisarNaPagina(conteudo, { ok: true, mensagem: AVISO_COPIADO });
}

/** Salva a imagem sob o botão direito no arquivo que a pessoa escolher. Cancelar não faz nada. */
async function salvarImagem(
  conteudo: WebContents,
  parametros: Electron.ContextMenuParams,
  deps: DepsMenuContexto
): Promise<void> {
  const imagem = await bytesDaImagem(conteudo, parametros);
  if (imagem === null) {
    avisarNaPagina(conteudo, { ok: false, erro: MENSAGEM_FALHA_SALVAR_IMAGEM });
    return;
  }
  const extensao = extensaoDaImagem(imagem.bytes, imagem.mime);
  const escolha = await caixaDeSalvar(deps.janelaPrincipal(), {
    title: 'Salvar imagem',
    defaultPath: join(app.getPath('downloads'), nomeDaImagem(new Date(), extensao)),
    filters: [{ name: 'Imagem', extensions: [extensao] }],
  });
  if (escolha.canceled || escolha.filePath === '') {
    return;
  }
  try {
    await writeFile(escolha.filePath, imagem.bytes);
  } catch {
    await caixaDeMensagem(deps.janelaPrincipal(), {
      type: 'error',
      title: 'Salvar imagem',
      message: MENSAGEM_FALHA_SALVAR_IMAGEM,
      buttons: ['Fechar'],
      noLink: true,
    });
    return;
  }
  avisarNaPagina(conteudo, { ok: true, mensagem: AVISO_IMAGEM_SALVA });
}

/** Itens de imagem do botão direito: copiar e salvar, seguidos de um separador. Falha aparece como aviso, nunca em silêncio. */
function itensDaImagem(
  conteudo: WebContents,
  parametros: Electron.ContextMenuParams,
  deps: DepsMenuContexto
): MenuItemConstructorOptions[] {
  return [
    {
      label: ROTULO_COPIAR_IMAGEM,
      click: () => {
        copiarImagem(conteudo, parametros).catch(() => avisarNaPagina(conteudo, { ok: false, erro: MENSAGEM_FALHA_COPIAR_IMAGEM }));
      },
    },
    {
      label: ROTULO_SALVAR_IMAGEM,
      click: () => {
        salvarImagem(conteudo, parametros, deps).catch(() => avisarNaPagina(conteudo, { ok: false, erro: MENSAGEM_FALHA_SALVAR_IMAGEM }));
      },
    },
    { type: 'separator' },
  ];
}

/** Copia o texto inteiro da bolha da mensagem (sem hora e sem status) e avisa com o toast. */
function copiarTextoDaBolha(conteudo: WebContents, texto: string): void {
  clipboard.writeText(texto);
  avisarNaPagina(conteudo, { ok: true, mensagem: AVISO_COPIADO });
}

/** Abre o menu na janela da conta, no ponto do clique. Sem janela (vista fechada), não abre nada. */
function abrirMenu(
  modelo: MenuItemConstructorOptions[],
  contaId: ContaId,
  parametros: Electron.ContextMenuParams,
  deps: DepsMenuContexto
): void {
  const onde = deps.ondeAbrir(contaId);
  if (onde === null || onde.janela.isDestroyed()) {
    return;
  }
  const posicao = posicaoDoCliqueNaJanela(onde.canto, { x: parametros.x, y: parametros.y });
  Menu.buildFromTemplate(modelo).popup({ window: onde.janela, x: posicao.x, y: posicao.y });
}

async function mostrarMenu(
  conteudo: WebContents,
  contaId: ContaId,
  parametros: Electron.ContextMenuParams,
  deps: DepsMenuContexto
): Promise<void> {
  const flags = parametros.editFlags;
  // A página manda a linha ou a mensagem sob o cursor por outro canal: dá um instante para ela chegar.
  await new Promise<void>((resolver) => setTimeout(resolver, ESPERA_DADOS_DA_PAGINA_MS));
  const servico = deps.acoes();
  const linha = servico === null ? null : deps.registro.linhaEm(conteudo.id, parametros.x, parametros.y);
  if (servico !== null && linha !== null) {
    if (!conteudo.isDestroyed()) {
      abrirMenu(itensDaLinha(servico, contaId, linha), contaId, parametros, deps);
    }
    return;
  }
  const mensagem = servico === null ? null : deps.registro.mensagemEm(conteudo.id, parametros.x, parametros.y);
  const [consulta, colunas, respostas] = await Promise.all([
    consultarLead(deps.crm, contaId),
    consultarColunas(deps.crm, contaId),
    itensDeRespostas(contaId, deps),
  ]);
  if (conteudo.isDestroyed()) {
    return;
  }
  const acoesDoLead =
    consulta.lead !== null
      ? itensDoLead(consulta.lead, contaId, deps, colunas)
      : itensSemLead(
          motivoDoLeadIndisponivel(consulta.situacao) ?? 'Sem lead',
          consulta.situacao === 'sem-projeto' && deps.abrirProjeto !== undefined ? () => deps.abrirProjeto?.(contaId) : null,
        );
  const imagem = tipoDeImagem(parametros.mediaType);
  const bolha = mensagem?.textoDaBolha ?? null;
  const modelo: MenuItemConstructorOptions[] = [
    ...(imagem === null ? [] : itensDaImagem(conteudo, parametros, deps)),
    // Os itens agem direto na página da conta, sem depender do foco da janela.
    { label: 'Recortar', click: () => conteudo.cut(), enabled: flags.canCut },
    { label: 'Copiar', click: () => conteudo.copy(), enabled: flags.canCopy },
    ...(bolha === null ? [] : [{ label: ROTULO_COPIAR_MENSAGEM, click: () => copiarTextoDaBolha(conteudo, bolha) }]),
    { label: 'Colar', click: () => conteudo.paste(), enabled: flags.canPaste },
    { label: 'Selecionar tudo', click: () => conteudo.selectAll(), enabled: flags.canSelectAll },
    { type: 'separator' },
    { label: 'Respostas rápidas', submenu: respostas },
    ...(servico !== null && mensagem !== null
      ? [{ type: 'separator' as const }, ...itensDaMensagem(servico, contaId, mensagem)]
      : []),
    { type: 'separator' },
    {
      label: 'Exportar conversa para texto',
      click: () => {
        exportarConversaEMostrar(contaId, deps).catch(() => {
          console.error('[Arthena Hub] Não consegui exportar a conversa.');
        });
      },
    },
    { type: 'separator' },
    ...acoesDoLead,
  ];
  abrirMenu(modelo, contaId, parametros, deps);
}

/**
 * Liga o menu de botão direito à página de uma conta. O menu traz Recortar, Copiar, Colar e Selecionar tudo,
 * e as ações do lead ligado ao contato aberto (mover, nota, etiqueta e abrir no Nexus).
 * Não lança: é chamado ao criar cada conta.
 */
export function instalarMenuDeContexto(conteudo: WebContents, contaId: ContaId, deps: DepsMenuContexto): void {
  if (comMenu.has(conteudo)) {
    return;
  }
  comMenu.add(conteudo);
  conteudo.on('context-menu', (_evento, parametros) => {
    mostrarMenu(conteudo, contaId, parametros, deps).catch(() => {
      console.error('[Arthena Hub] Não consegui abrir o menu de botão direito.');
    });
  });
}
