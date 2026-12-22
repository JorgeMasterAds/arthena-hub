import { join } from 'node:path';
import { ErroApp } from '../core/erros';
import { formatarDataHora } from '../core/formatacao';
import {
  acrescentarNaNota,
  chaveDoTelefone,
  encontrarNota,
  gravarNota,
  ordenarNotas,
  validarContato,
  validarTextoNota
} from '../core/notas';
import type { AvisoNotaMudou, ContaId, Nota } from '../core/tipos';
import { alterarJson, lerJson } from './armazenamento';
import { type Caminhos, pastaDaConta } from './caminhos';

/**
 * Notas por contato. Cada conta tem o próprio notas.json, dentro da pasta da conta.
 * A chave preferida é o telefone; notas antigas, só com o nome, continuam valendo e ganham o telefone
 * no primeiro salvamento em que ele for conhecido.
 */
export interface ServicoNotas {
  listar(contaId: ContaId): Promise<Nota[]>;
  obter(contaId: ContaId, contato: string, telefone?: string | null): Promise<Nota | null>;
  /** Texto vazio remove a nota e devolve null. */
  salvar(contaId: ContaId, contato: string, texto: string, telefone?: string | null): Promise<Nota | null>;
  /** Acrescenta o texto ao fim da nota, com a data e a hora, sem apagar nada. Lê e grava na mesma fila. */
  acrescentar(contaId: ContaId, contato: string, texto: string, telefone?: string | null): Promise<Nota>;
}

export interface OpcoesServicoNotas {
  /** Chamado depois de cada gravação, para o painel mostrar a nota nova. */
  aoMudar?: (aviso: AvisoNotaMudou) => void;
  /** Relógio, para testes. */
  agora?: () => Date;
}

export function criarServicoNotas(caminhos: Caminhos, opcoes: OpcoesServicoNotas = {}): ServicoNotas {
  // pastaDaConta recusa ids fora do padrão antes de qualquer acesso ao disco.
  const arquivoDaConta = (contaId: ContaId): string => join(pastaDaConta(caminhos, contaId), 'notas.json');
  const agora = opcoes.agora ?? (() => new Date());

  function exigirContato(contato: string): string {
    const contatoValido = validarContato(contato);
    if (!contatoValido.ok) {
      throw new ErroApp(contatoValido.erro, 'CONTATO_INVALIDO');
    }
    return contatoValido.contato;
  }

  function exigirTexto(texto: string): string {
    const textoValido = validarTextoNota(texto);
    if (!textoValido.ok) {
      throw new ErroApp(textoValido.erro, 'TEXTO_INVALIDO');
    }
    return textoValido.texto;
  }

  function avisar(contaId: ContaId, contato: string, telefone: string | null): void {
    try {
      opcoes.aoMudar?.({ contaId, contato, telefone });
    } catch {
      // O aviso é só para a tela. Falhar aqui não pode desfazer a nota já gravada.
    }
  }

  /** Grava na fila do arquivo e devolve a nota como ficou (null quando foi removida). */
  async function gravar(
    contaId: ContaId,
    contato: string,
    telefone: string | null | undefined,
    textoNovo: (anterior: Nota | null) => string
  ): Promise<Nota | null> {
    const arquivo = arquivoDaConta(contaId);
    let resultado: Nota | null = null;
    // Dentro da fila: duas notas salvas juntas não apagam uma à outra.
    await alterarJson<Nota[]>(arquivo, [], (atual) => {
      const anterior = encontrarNota(atual, contato, telefone);
      const texto = exigirTexto(textoNovo(anterior));
      const lista = gravarNota(atual, { contaId, contato, telefone, texto, agora: agora().toISOString() });
      resultado = texto === '' ? null : (lista[lista.length - 1] ?? null);
      return lista;
    });
    const salva = resultado as Nota | null;
    avisar(contaId, contato, salva?.telefone ?? chaveDoTelefone(telefone));
    return salva;
  }

  return {
    async listar(contaId) {
      const arquivo = arquivoDaConta(contaId);
      return ordenarNotas(await lerJson<Nota[]>(arquivo, []));
    },

    async obter(contaId, contato, telefone) {
      const arquivo = arquivoDaConta(contaId);
      const contatoValido = validarContato(contato);
      if (!contatoValido.ok) {
        return null;
      }
      const notas = await lerJson<Nota[]>(arquivo, []);
      return encontrarNota(notas, contatoValido.contato, telefone);
    },

    async salvar(contaId, contato, texto, telefone) {
      // Antes de entrar na fila: um texto grande demais nem chega a tocar no arquivo.
      const chave = exigirContato(contato);
      const conteudo = exigirTexto(texto);
      return gravar(contaId, chave, telefone, () => conteudo);
    },

    async acrescentar(contaId, contato, texto, telefone) {
      const chave = exigirContato(contato);
      const acrescimo = texto.trim();
      if (acrescimo === '') {
        throw new ErroApp('Informe o texto para acrescentar à nota.', 'TEXTO_INVALIDO');
      }
      const carimbo = formatarDataHora(agora().toISOString());
      const salva = await gravar(contaId, chave, telefone, (anterior) =>
        acrescentarNaNota(anterior?.texto ?? '', acrescimo, carimbo)
      );
      if (salva === null) {
        throw new ErroApp('Não consegui salvar a nota. Tente de novo.', 'SALVAR_FALHOU');
      }
      return salva;
    }
  };
}
