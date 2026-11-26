/**
 * Espelho dos canais da página do Instagram (src/insta/nucleo/canais.ts). Os valores precisam ser iguais aos de lá.
 *
 * Por que existe: o preload da página roda em modo sandbox, que não carrega módulo local com require. Por isso
 * nenhum arquivo de src/insta/pagina importa src/insta/nucleo/canais.ts.
 *
 * Se um nome de canal mudar em src/insta/nucleo/canais.ts, mude também aqui.
 */
export const CANAIS_PAGINA = {
  playerConfig: 'insta-pagina:player-config',
  playerConfigMudou: 'insta-pagina:player-config-mudou',
  inserirCss: 'insta-pagina:inserir-css',
  baixarDaPagina: 'insta-baixar:da-pagina',
  diagnosticoBarra: 'insta-pagina:diagnostico-barra',
  linkSobCursor: 'insta-pagina:link-sob-cursor',
  abrirAba: 'insta-pagina:abrir-aba',
  listarRespostas: 'insta-pagina:listar-respostas',
  // Modo privacidade: mesmos canais do WhatsApp (src/core/canais.ts, CANAIS.whatsapp).
  modoPrivacidade: 'whatsapp:modo-privacidade',
  alternarModoPrivacidade: 'whatsapp:alternar-modo-privacidade',
} as const;
