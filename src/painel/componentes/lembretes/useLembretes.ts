import { useCallback, useEffect, useRef, useState } from 'react';
import type { DadosNovoLembrete, Lembrete, Resultado } from '../../../core/tipos';

export type SituacaoLembretes = 'carregando' | 'pronto' | 'erro';

/** Chama a ponte com o processo principal. Falha inesperada vira resultado de erro, nunca exceção na tela. */
async function chamarPonte<T>(chamada: () => Promise<Resultado<T>>): Promise<Resultado<T>> {
  try {
    return await chamada();
  } catch {
    return { ok: false, erro: 'Não consegui falar com o app. Tente de novo.' };
  }
}

/**
 * Lembretes de retorno de uma conta. Lê a lista ao trocar de conta e relê depois de criar, concluir ou excluir,
 * para a tela sempre mostrar o que está gravado. Ids em andamento ficam marcados, para não haver envio duplo.
 */
export function useLembretes(contaId: string) {
  const [lista, setLista] = useState<Lembrete[]>([]);
  const [situacao, setSituacao] = useState<SituacaoLembretes>('carregando');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupados, setOcupados] = useState<ReadonlySet<string>>(() => new Set());
  const emAndamentoRef = useRef(new Set<string>());
  // Leituras antigas (outra conta, ou antes de uma ação) não mexem na tela.
  const versaoRef = useRef(0);

  const carregar = useCallback(
    async (silencioso = false): Promise<void> => {
      const versao = ++versaoRef.current;
      if (!silencioso) {
        setSituacao('carregando');
        setErro(null);
      }
      const resultado = await chamarPonte(() => window.arthenaZap.lembretes.listar(contaId));
      if (versao !== versaoRef.current) return;
      if (resultado.ok) {
        setLista(resultado.dados);
        setErro(null);
        setSituacao('pronto');
      } else {
        setErro(resultado.erro);
        setSituacao('erro');
      }
    },
    [contaId],
  );

  useEffect(() => {
    setLista([]);
    void carregar();
  }, [carregar]);

  function marcarOcupado(id: string, ligado: boolean): void {
    if (ligado) emAndamentoRef.current.add(id);
    else emAndamentoRef.current.delete(id);
    setOcupados(new Set(emAndamentoRef.current));
  }

  const criar = useCallback(
    async (dados: DadosNovoLembrete): Promise<Resultado<Lembrete>> => {
      const resultado = await chamarPonte(() => window.arthenaZap.lembretes.criar(dados));
      if (resultado.ok) void carregar(true);
      return resultado;
    },
    [carregar],
  );

  const concluir = useCallback(
    async (id: string): Promise<Resultado<Lembrete>> => {
      if (emAndamentoRef.current.has(id)) {
        return { ok: false, erro: 'Esse retorno já está sendo atualizado.' };
      }
      marcarOcupado(id, true);
      const resultado = await chamarPonte(() => window.arthenaZap.lembretes.concluir(id));
      marcarOcupado(id, false);
      if (resultado.ok) void carregar(true);
      return resultado;
    },
    [carregar],
  );

  const excluir = useCallback(
    async (id: string): Promise<Resultado<void>> => {
      if (emAndamentoRef.current.has(id)) {
        return { ok: false, erro: 'Esse retorno já está sendo atualizado.' };
      }
      marcarOcupado(id, true);
      const resultado = await chamarPonte(() => window.arthenaZap.lembretes.excluir(id));
      marcarOcupado(id, false);
      if (resultado.ok) void carregar(true);
      return resultado;
    },
    [carregar],
  );

  return { lista, situacao, erro, ocupados, carregar, criar, concluir, excluir };
}
