import { ErroApp } from '../../core/erros';
import type { CanalIpc } from '../../desktop/ipc-base';
import { dadosInvalidos, lerBooleano, lerObjeto, lerTexto } from '../../desktop/ipc-leitura';
import { CANAIS_INSTA } from '../nucleo/canais';
import { ehTipoPublicacao } from '../nucleo/publicacao';
import type { ServicoPublicacao } from '../nucleo/publicacao-servico';
import type { PedidoPublicacao, TipoPublicacao } from '../nucleo/tipos';

/** O que os canais de publicação precisam do resto do app. */
export interface DependenciasIpcPublicacao {
  servico: ServicoPublicacao;
  /** Diálogo de arquivo (fotos e vídeos; só vídeo no Reel; um só fora do post). Devolve os caminhos, ou lista vazia se cancelou. */
  escolherCaminhos(tipo: TipoPublicacao): Promise<string[]>;
  copiarTexto(texto: string): void;
}

function lerTipo(valor: unknown): TipoPublicacao {
  if (!ehTipoPublicacao(valor)) throw new ErroApp('Escolha o tipo: post, reel ou story.', 'TIPO_INVALIDO');
  return valor;
}

function lerCaminhos(valor: unknown): string[] {
  if (!Array.isArray(valor)) throw dadosInvalidos();
  return valor.map((item: unknown) => {
    if (typeof item !== 'string') throw dadosInvalidos();
    return item;
  });
}

/** Pedido de publicação: conta, tipo, caminhos e legenda. A legenda vazia é aceita (o Instagram não exige). */
function lerPedido(entrada: unknown): PedidoPublicacao {
  const dados = lerObjeto(entrada);
  return {
    contaId: lerTexto(dados.contaId),
    tipo: lerTipo(dados.tipo),
    caminhos: lerCaminhos(dados.caminhos),
    legenda: typeof dados.legenda === 'string' ? dados.legenda : '',
  };
}

/**
 * Canais da aba Publicar. Cada um confere o próprio argumento e devolve o Resultado padrão (o canal faz isso).
 * Nenhum canal publica: o executar só prepara a aba, e o lembrete só avisa.
 */
export function registrarIpcPublicacao(canal: CanalIpc, deps: DependenciasIpcPublicacao): void {
  canal(CANAIS_INSTA.publicar.escolherArquivos, async (entrada) => {
    const tipo = lerTipo(lerObjeto(entrada).tipo);
    const caminhos = await deps.escolherCaminhos(tipo);
    if (caminhos.length === 0) return [];
    return deps.servico.lerArquivos(caminhos);
  });
  canal(CANAIS_INSTA.publicar.listarModelos, async (entrada) =>
    deps.servico.listarModelos(lerTexto(lerObjeto(entrada).contaId)),
  );
  canal(CANAIS_INSTA.publicar.salvarModelo, async (entrada) => {
    const dados = lerObjeto(entrada);
    return deps.servico.salvarModelo(lerTexto(dados.contaId), lerObjeto(dados.modelo));
  });
  canal(CANAIS_INSTA.publicar.excluirModelo, async (entrada) => {
    const dados = lerObjeto(entrada);
    return deps.servico.excluirModelo(lerTexto(dados.contaId), lerTexto(dados.id));
  });
  canal(CANAIS_INSTA.publicar.executar, async (entrada) => deps.servico.executar(lerPedido(entrada)));
  canal(CANAIS_INSTA.publicar.agendar, async (entrada) => {
    const dados = lerObjeto(entrada);
    return deps.servico.agendar(lerPedido(entrada), dados.quando);
  });
  canal(CANAIS_INSTA.publicar.listarAgendamentos, async (entrada) =>
    deps.servico.listarAgendamentos(lerTexto(lerObjeto(entrada).contaId)),
  );
  canal(CANAIS_INSTA.publicar.cancelarAgendamento, async (entrada) => {
    const dados = lerObjeto(entrada);
    return deps.servico.cancelarAgendamento(lerTexto(dados.contaId), lerTexto(dados.id));
  });
  canal(CANAIS_INSTA.publicar.listarPublicacoes, async (entrada) =>
    deps.servico.listarPublicacoes(lerTexto(lerObjeto(entrada).contaId)),
  );
  canal(CANAIS_INSTA.publicar.confirmarPublicacao, async (entrada) => {
    const dados = lerObjeto(entrada);
    return deps.servico.confirmarPublicacao(lerTexto(dados.contaId), lerTexto(dados.id), lerBooleano(dados.publicou));
  });
  canal(CANAIS_INSTA.publicar.copiarTexto, async (entrada) => {
    const texto = lerObjeto(entrada).texto;
    if (typeof texto !== 'string') throw dadosInvalidos();
    if (texto.trim() !== '') deps.copiarTexto(texto);
  });
}
