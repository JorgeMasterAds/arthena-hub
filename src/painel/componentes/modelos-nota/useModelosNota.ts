import { useCallback, useEffect, useRef, useState } from 'react';
import type { ModeloNota, Resultado } from '../../../core/tipos';

export type SituacaoModelos = 'carregando' | 'pronto' | 'erro';

export interface DadosSalvarModelo {
  id?: string;
  titulo: string;
  texto: string;
}

/** Chama a ponte com o processo principal. Falha inesperada vira resultado de erro, nunca exceção na tela. */
async function chamarPonte<T>(chamada: () => Promise<Resultado<T>>): Promise<Resultado<T>> {
  try {
    return await chamada();
  } catch {
    return { ok: false, erro: 'Não consegui falar com o app. Tente de novo.' };
  }
}

/**
 * Lista de modelos de nota da aba Notas. Carrega ao abrir a aba e mantém a lista em dia
 * depois de salvar ou excluir, sem nova leitura.
 */
export function useModelosNota() {
  const [lista, setLista] = useState<ModeloNota[]>([]);
  const [situacao, setSituacao] = useState<SituacaoModelos>('carregando');
  const [erro, setErro] = useState<string | null>(null);
  // Leituras antigas que chegam depois de uma nova não mexem na tela.
  const versaoRef = useRef(0);

  const carregar = useCallback(async (): Promise<void> => {
    const versao = ++versaoRef.current;
    setSituacao('carregando');
    setErro(null);
    const resultado = await chamarPonte(() => window.arthenaZap.modelosNota.listar());
    if (versao !== versaoRef.current) return;
    if (resultado.ok) {
      setLista(resultado.dados);
      setSituacao('pronto');
    } else {
      setErro(resultado.erro);
      setSituacao('erro');
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const salvar = useCallback(async (dados: DadosSalvarModelo): Promise<Resultado<ModeloNota>> => {
    const resultado = await chamarPonte(() => window.arthenaZap.modelosNota.salvar(dados));
    if (resultado.ok) {
      const salvo = resultado.dados;
      setLista((atuais) =>
        atuais.some((modelo) => modelo.id === salvo.id)
          ? atuais.map((modelo) => (modelo.id === salvo.id ? salvo : modelo))
          : [...atuais, salvo],
      );
    }
    return resultado;
  }, []);

  const excluir = useCallback(async (id: string): Promise<Resultado<void>> => {
    const resultado = await chamarPonte(() => window.arthenaZap.modelosNota.excluir(id));
    if (resultado.ok) {
      setLista((atuais) => atuais.filter((modelo) => modelo.id !== id));
    }
    return resultado;
  }, []);

  return { lista, situacao, erro, carregar, salvar, excluir };
}
