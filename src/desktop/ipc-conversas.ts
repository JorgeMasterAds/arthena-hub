import { montarLinkConversa } from '../core/abrir-conversa';
import { CANAIS } from '../core/canais';
import { plataformaDaConta } from '../core/contas';
import { ErroApp } from '../core/erros';
import type { Conta, ContaId } from '../core/tipos';
import { type CanalIpc, garantirConta, lerObjeto, lerTexto, lerTextoOpcional } from './ipc-base';
import type { Janelas } from './janelas';

/** O que o canal precisa do processo principal: as janelas das contas, as contas e a conta ativa. */
export interface DependenciasConversas {
  janelas: Janelas;
  listarContas(): Conta[];
  definirContaAtiva(id: ContaId | null): void;
}

/**
 * Canal "Nova conversa por número" (painel -> processo principal). Confere a conta (tem de ser do WhatsApp) e o número,
 * seleciona a conta como o contas:ativar faz e manda a página dela para o link do WhatsApp Web. Nunca envia a mensagem.
 */
export function registrarIpcConversas(canal: CanalIpc, deps: DependenciasConversas): void {
  canal(CANAIS.conversas.abrirPorNumero, async (entrada) => {
    const dados = lerObjeto(entrada);
    const contaId = lerTexto(dados.contaId);
    garantirConta(contaId);
    const conta = deps.listarContas().find((item) => item.id === contaId);
    if (conta !== undefined && plataformaDaConta(conta) !== 'whatsapp') {
      throw new ErroApp('Essa conta não é do WhatsApp. Escolha uma conta do WhatsApp.', 'CONTA_NAO_WHATSAPP');
    }
    const link = montarLinkConversa({ numero: lerTexto(dados.numero), texto: lerTextoOpcional(dados.texto) ?? '' });
    if (!link.ok) {
      throw new ErroApp(link.erro, 'NUMERO_INVALIDO');
    }
    const vista = deps.janelas.vistaDaConta(contaId);
    if (vista === null || vista.webContents.isDestroyed()) {
      throw new ErroApp('A conta ainda não está pronta. Tente de novo em instantes.', 'CONTA_SEM_PAGINA');
    }
    // Mesmo caminho do contas:ativar: a conta vira a ativa e a janela mostra a página dela.
    deps.definirContaAtiva(contaId);
    deps.janelas.ativarConta(contaId);
    vista.webContents.loadURL(link.url).catch(() => {
      console.error('Não consegui abrir a conversa no WhatsApp desta conta.');
    });
    return undefined;
  });
}
