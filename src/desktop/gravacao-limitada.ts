/**
 * Limita gravações repetidas (por exemplo, de diagnóstico) a no máximo uma por intervalo.
 * O que chega no meio do intervalo não se perde: fica guardado e só o último valor é gravado quando o intervalo acaba.
 */
export function criarGravacaoLimitada<T>(
  gravar: (valor: T) => void,
  intervaloMs: number,
  relogio: {
    agora?: () => number;
    agendar?: (tarefa: () => void, atrasoMs: number) => void;
  } = {}
): (valor: T) => void {
  const agora = relogio.agora ?? Date.now;
  const agendar =
    relogio.agendar ??
    ((tarefa: () => void, atrasoMs: number) => {
      // unref: uma gravação pendente não segura o app aberto.
      setTimeout(tarefa, atrasoMs).unref?.();
    });
  let ultima = Number.NEGATIVE_INFINITY;
  let pendente: { valor: T } | null = null;
  let agendada = false;

  return (valor) => {
    const instante = agora();
    if (!agendada && instante - ultima >= intervaloMs) {
      ultima = instante;
      gravar(valor);
      return;
    }
    pendente = { valor };
    if (agendada) {
      return;
    }
    agendada = true;
    agendar(() => {
      agendada = false;
      const proxima = pendente;
      pendente = null;
      if (proxima !== null) {
        ultima = agora();
        gravar(proxima.valor);
      }
    }, Math.max(0, ultima + intervaloMs - instante));
  };
}
