import type { ContaId, LeadCrm } from '../../../core/tipos';
import { resultadoSeguro } from '../../ponte';
import type { ConfirmacaoCrm } from './modelo-crm';

/** Resultado de uma gravação no CRM, já com a frase que o usuário vê. */
export type ResultadoEscritaCrm =
  | { ok: true; mensagem: string; lead: LeadCrm | null; notaNova: boolean }
  | { ok: false; erro: string; codigo?: string };

/**
 * Grava no CRM a escolha que o usuário confirmou na ConfirmarAcao.
 * Nunca envia nada ao WhatsApp.
 */
export async function executarEscritaCrm(contaId: ContaId, escolha: ConfirmacaoCrm): Promise<ResultadoEscritaCrm> {
  if (escolha.tipo === 'mover') {
    const resultado = await resultadoSeguro(
      window.arthenaZap.crm.mover(contaId, escolha.alvo.leadId, escolha.colunaId),
    );
    if (!resultado.ok) return { ok: false, erro: resultado.erro, codigo: resultado.codigo };
    return { ok: true, mensagem: `Movido para ${escolha.colunaNome}.`, lead: resultado.dados, notaNova: false };
  }
  if (escolha.tipo === 'etiqueta') {
    // Categoria nova: o Nexus precisa dela no projeto antes de pôr no lead (create_tag, depois tag_lead).
    if (escolha.nova === true && !escolha.remover) {
      const criada = await resultadoSeguro(window.arthenaZap.crm.criarEtiqueta(contaId, escolha.etiqueta));
      if (!criada.ok) return { ok: false, erro: criada.erro, codigo: criada.codigo };
    }
    const resultado = await resultadoSeguro(
      window.arthenaZap.crm.etiquetar(contaId, escolha.alvo.leadId, escolha.etiqueta, escolha.remover),
    );
    if (!resultado.ok) return { ok: false, erro: resultado.erro, codigo: resultado.codigo };
    const mensagem = escolha.remover ? 'Etiqueta removida.' : 'Etiqueta adicionada.';
    return { ok: true, mensagem, lead: resultado.dados, notaNova: false };
  }
  const resultado = await resultadoSeguro(
    window.arthenaZap.crm.adicionarNota(contaId, escolha.alvo.leadId, escolha.texto, escolha.titulo),
  );
  if (!resultado.ok) return { ok: false, erro: resultado.erro, codigo: resultado.codigo };
  return { ok: true, mensagem: 'Nota salva no Nexus.', lead: null, notaNova: true };
}

/** Título, descrição e botão da ConfirmarAcao para a escolha feita. */
export function textosConfirmacaoCrm(escolha: ConfirmacaoCrm | null): {
  titulo: string;
  descricao: string;
  textoConfirmar: string;
} {
  if (escolha === null) return { titulo: '', descricao: '', textoConfirmar: '' };
  const nome = escolha.alvo.leadNome;
  if (escolha.tipo === 'mover') {
    return {
      titulo: `Mover ${nome} para ${escolha.colunaNome}?`,
      descricao: 'Só a coluna do lead muda no CRM. Nada é enviado no WhatsApp.',
      textoConfirmar: 'Mover lead',
    };
  }
  if (escolha.tipo === 'etiqueta') {
    const titulo = escolha.remover
      ? `Remover a etiqueta "${escolha.etiqueta}" de ${nome}?`
      : escolha.nova === true
        ? `Pôr a categoria "${escolha.etiqueta}" em ${nome}?`
        : `Adicionar a etiqueta "${escolha.etiqueta}" a ${nome}?`;
    return {
      titulo,
      descricao: 'Só o CRM é alterado. Nada é enviado no WhatsApp.',
      textoConfirmar: escolha.remover ? 'Remover etiqueta' : 'Adicionar etiqueta',
    };
  }
  return {
    titulo: `Salvar nota em ${nome}?`,
    descricao: `Nota: “${escolha.texto}”. Ela fica só no CRM. Nada é enviado no WhatsApp.`,
    textoConfirmar: 'Salvar nota',
  };
}
