/**
 * Espelho de CANAIS.whatsapp (src/core/canais.ts). Os valores precisam ser iguais aos de lá.
 *
 * Por que existe: o preload do WhatsApp roda em modo sandbox, que não consegue carregar módulo local
 * com require. Se o build colocasse src/core/canais.ts num bloco compartilhado com o preload do painel,
 * a ponte deixaria de funcionar. Por isso nenhum arquivo de src/whatsapp importa src/core/canais.ts.
 *
 * Se um nome de canal mudar em src/core/canais.ts, mude também aqui.
 */
export const CANAIS_WHATSAPP = {
  contato: 'whatsapp:contato',
  audio: 'whatsapp:audio',
  pedirMensagens: 'whatsapp:pedir-mensagens',
  pedirContato: 'whatsapp:pedir-contato',
  pedirTelefone: 'whatsapp:pedir-telefone',
  inserirTexto: 'whatsapp:inserir-texto',
  resposta: 'whatsapp:resposta',
  naoLidas: 'whatsapp:nao-lidas',
  linhaSobCursor: 'whatsapp:linha-sob-cursor',
  mensagemSobCursor: 'whatsapp:mensagem-sob-cursor',
  acaoDaPagina: 'whatsapp:acao',
  abrirLinha: 'whatsapp:abrir-linha',
  estadoLead: 'whatsapp:estado-lead',
  abrirRespostas: 'whatsapp:abrir-respostas',
  fotoPerfil: 'whatsapp:foto-perfil',
  modoPrivacidade: 'whatsapp:modo-privacidade',
  alternarModoPrivacidade: 'whatsapp:alternar-modo-privacidade',
  listarRespostas: 'whatsapp:listar-respostas',
  aviso: 'whatsapp:aviso',
  copiarImagemAberta: 'whatsapp:copiar-imagem-aberta',
  semResposta: 'whatsapp:sem-resposta',
  modoLayout: 'whatsapp:modo-layout',
  pedirModoLayout: 'whatsapp:pedir-modo-layout',
  notaRapida: 'whatsapp:nota-rapida',
  enviarAudioGravado: 'whatsapp:enviar-audio-gravado',
} as const;
