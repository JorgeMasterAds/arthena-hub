import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

export type TemaPreferido = 'escuro' | 'claro';

const CHAVE_TEMA = 'arthena-zap:tema';

/** Tema guardado no próprio painel. Sem nada guardado, vale o escuro. */
export function lerTema(): TemaPreferido {
  try {
    return localStorage.getItem(CHAVE_TEMA) === 'claro' ? 'claro' : 'escuro';
  } catch {
    return 'escuro';
  }
}

function salvarTema(tema: TemaPreferido): void {
  try {
    localStorage.setItem(CHAVE_TEMA, tema);
  } catch {
    // Sem armazenamento disponível: a escolha vale só até fechar o painel.
  }
}

/** Aplica o tema no elemento raiz. As cores vêm dos tokens de estilos.css. */
export function aplicarTema(tema: TemaPreferido): void {
  document.documentElement.dataset.tema = tema;
}

interface ValorTema {
  tema: TemaPreferido;
  definirTema: (tema: TemaPreferido) => void;
}

const ContextoTema = createContext<ValorTema | null>(null);

export function ProvedorTema({ children }: { children: ReactNode }) {
  const [tema, setTema] = useState<TemaPreferido>(lerTema);

  useEffect(() => {
    aplicarTema(tema);
  }, [tema]);

  const definirTema = useCallback((novo: TemaPreferido) => {
    salvarTema(novo);
    setTema(novo);
  }, []);

  const valor = useMemo(() => ({ tema, definirTema }), [tema, definirTema]);
  return <ContextoTema.Provider value={valor}>{children}</ContextoTema.Provider>;
}

export function useTema(): ValorTema {
  const valor = useContext(ContextoTema);
  if (!valor) {
    throw new Error('useTema precisa estar dentro de ProvedorTema.');
  }
  return valor;
}
