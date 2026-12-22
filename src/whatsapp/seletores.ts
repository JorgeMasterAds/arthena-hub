/**
 * Seletores da página do WhatsApp Web usados pela ponte.
 *
 * ATENÇÃO: o WhatsApp Web muda a estrutura do HTML com frequência, sem aviso. Quando o nome
 * do contato, as mensagens ou a inserção de texto pararem de funcionar, o primeiro lugar para
 * ajustar é este arquivo. A leitura (leitura.ts) e a inserção (insercao.ts) usam só estes nomes;
 * não repita seletores em outro lugar.
 *
 * A página simulada de testes (tests/e2e/fixtures/whatsapp-simulado.html) imita esta estrutura.
 * Ao mudar um seletor aqui, ajuste também a página simulada.
 *
 * Pontos de risco:
 * - tituloConversa: a ordem da lista define a preferência. Se o cabeçalho passar a trazer outro
 *   texto antes do nome (por exemplo, um status de presença), a leitura pega o texto errado.
 * - caixaDeTexto: é um campo editável. Se o WhatsApp trocar o tipo do campo, a inserção falha
 *   com aviso claro e nada é enviado.
 * - linhaDeMensagem: depende do atributo data-pre-plain-text, que traz "[HH:mm, dd/mm/aaaa] Nome: ".
 *   Se o formato mudar, hora, data e autor ficam vazios, mas o texto continua sendo lido.
 * - textoDaMensagem: só o primeiro trecho de texto de cada mensagem é lido. Mensagens com mais de
 *   um trecho saem incompletas.
 * - mensagemMinha: ".message-out" marca as mensagens enviadas pela própria pessoa. Se a classe
 *   mudar, todas as mensagens passam a parecer recebidas.
 * - fotoDoProprioNumero e fotoDoBotaoPerfil: foto do próprio número. A busca (foto-perfil.ts) tenta, nesta ordem,
 *   os seletores antigos do cabeçalho lateral, o botão Perfil do menu lateral (fotoDoBotaoPerfil) e a imagem da linha
 *   da lista cujo nome termina com "(você)" (ver linhaEhDoProprioNumero em diagnostico-foto.ts). Imagem de contato
 *   nunca é escolhida. painelDaConversa e barraDeNavegacao só servem ao diagnóstico. A escolha é feita por
 *   escolherFotoPropria (diagnostico-foto.ts).
 * - barraDoRodape: ícones de emoji, figurinha e anexo. O botão de respostas entra antes do primeiro deles,
 *   na mesma linha da caixa de texto. Sem nenhum, o botão fica onde estava.
 *
 * Limite de produto: nunca adicione aqui seletor de botão de envio. O envio é sempre um clique da
 * pessoa, dentro do próprio WhatsApp Web.
 */
export const SELETORES = {
  cabecalhoConversa: '#main header',
  tituloConversa: [
    '#main header span[title]',
    '#main header [data-testid="conversation-info-header-chat-title"]',
    '#main header span[dir="auto"]',
  ],
  caixaDeTexto: [
    '#main footer div[contenteditable="true"][role="textbox"]',
    '#main footer div[contenteditable="true"]',
  ],
  // Mensagens com o atributo data-id, que traz o identificador do chat: "false_5511999999999@c.us_<id>".
  // Só o identificador é lido, nunca o texto. Se o formato mudar, o telefone cai para o cabeçalho.
  identificadorDeMensagem: '#main [data-id]',
  atributoIdentificador: 'data-id',
  linhaDeMensagem: '#main [data-pre-plain-text]',
  textoDaMensagem: 'span.selectable-text',
  mensagemMinha: '.message-out',
  // Lista de conversas (lateral esquerda) e suas linhas: leitura, abrir conversa e a linha "(você)" da foto.
  listaDeConversas: '#pane-side',
  linhaDaLista: [
    '#pane-side [role="listitem"]',
    '#pane-side [data-testid="cell-frame-container"]',
    '#pane-side [role="row"]',
  ],
  tituloDaLinha: ['span[title]', '[dir="auto"][title]'],
  identificadorDaLinha: ['[data-id]'],
  // Mensagem dentro da conversa: o bloco que carrega o data-id e a classe de entrada ou saída.
  blocoDeMensagem: ['.message-in', '.message-out', '[data-id]'],
  audioDaMensagem: ['audio', '[data-icon="audio-play"]', '[data-testid="audio-play"]', '[data-icon="ptt-status"]'],
  // Estratégia 'seletor' da foto do próprio número: os seletores antigos, no cabeçalho do painel lateral. Ficam para a
  // página simulada continuar valendo. No WhatsApp real não casam: o diagnóstico de 16/10 não achou "#side header".
  fotoDoProprioNumero: ['#side header [role="button"] img', '#side header img'],
  // Estratégia 'botao-perfil': a foto do botão Perfil do menu lateral, marcado pelo data-testid menu-bar-userpic. É a
  // foto do próprio número por definição. Não foi conferido no WhatsApp real; o diagnóstico mostra quantas imagens casam.
  fotoDoBotaoPerfil: ['[data-testid="menu-bar-userpic"] img'],
  // Painéis usados só pelo diagnóstico da foto (foto-perfil.ts). Não foram conferidos no WhatsApp real.
  painelDaConversa: '#main',
  barraDeNavegacao: 'nav',
  // Modo app (vertical.ts), conferido no WhatsApp Web real em 13/11/2026. A barra de ícones da esquerda não é uma tag nav:
  // os botões dela têm data-testid "navbar-...". As tags nav e role navigation ficam como reserva.
  barraDeIcones: ['[data-testid^="navbar-"]', 'nav', '[role="navigation"]'],
  // Coluna da conversa no modo app: a que contém a conversa aberta (#main) ou o painel de boas-vindas, sem conversa.
  colunaDaConversa: ['#main', '[data-testid="conversation-panel-wrapper"]', '[data-testid="intro-panel"]'],
  // Gaveta do painel de dados do contato (à direita da conversa). No modo app, o vertical.ts marca a gaveta aberta e mede a largura dela.
  gavetaDoContato: ['[data-testid="drawer-right"]'],
  // Ícones de emoji, figurinha e anexo na barra de botões do rodapé. Só leitura, para posicionar o botão.
  barraDoRodape: [
    '[data-icon="smiley"]',
    '[data-icon="emoji-smiley"]',
    '[data-icon="sticker"]',
    '[data-icon="attach-menu-plus"]',
    '[data-icon="plus"]',
  ],
} as const;
