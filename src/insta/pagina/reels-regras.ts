/**
 * Regras puras do "Avançar sozinho no Reels". Funções puras, sem DOM: a página (reels-controle.ts) as usa.
 */

/** Quanto antes do fim já vale como "terminou". O tempo lido vem espaçado, então a última leitura pode ficar antes do fim. */
const MARGEM_FIM_SEGUNDOS = 1;

/** Quanto depois do começo ainda vale como "voltou ao início". */
const MARGEM_INICIO_SEGUNDOS = 1;

/** Intervalo mínimo entre dois avanços automáticos, para um mesmo término não virar dois passos. */
export const INTERVALO_MINIMO_AVANCO_MS = 1500;

/** A rota é a de Reels: /reels ou /reel/<código>. */
export function ehRotaDeReels(caminho: string): boolean {
  return caminho.startsWith('/reels') || caminho.startsWith('/reel/');
}

/**
 * O vídeo voltou ao início sozinho: estava perto do fim e agora está perto do começo. Com o Reel em loop, o Instagram
 * reinicia o vídeo sem disparar o evento de fim, então é essa volta que mostra o término.
 */
export function voltouAoInicio(anterior: number, atual: number, duracao: number): boolean {
  if (!Number.isFinite(anterior) || !Number.isFinite(atual) || !Number.isFinite(duracao) || duracao <= 0) return false;
  const estavaNoFim = anterior >= duracao - MARGEM_FIM_SEGUNDOS;
  const estaNoComeco = atual <= MARGEM_INICIO_SEGUNDOS;
  return estavaNoFim && estaNoComeco && atual < anterior;
}

/** O que precisa valer agora para o avanço acontecer. */
export interface EstadoDoAvanco {
  /** A preferência "Avançar sozinho no Reels" está ligada. */
  ligado: boolean;
  /** A rota atual é a de Reels. */
  emReels: boolean;
  /** O foco está numa caixa de texto (comentário, busca). */
  digitando: boolean;
  /** Há um diálogo visível aberto, como os comentários. */
  dialogoAberto: boolean;
  /** O vídeo que terminou (ou voltou ao início) é o do Reel visível. */
  videoEhOVisivel: boolean;
  /** Milissegundos desde o último avanço automático. Infinity quando ainda não houve. */
  desdeUltimoAvancoMs: number;
}

/** Pode passar para o próximo Reel agora? Só com a preferência ligada, sem digitação, sem diálogo e fora do intervalo mínimo. */
export function podeAvancarReel(estado: EstadoDoAvanco): boolean {
  return (
    estado.ligado &&
    estado.emReels &&
    !estado.digitando &&
    !estado.dialogoAberto &&
    estado.videoEhOVisivel &&
    estado.desdeUltimoAvancoMs >= INTERVALO_MINIMO_AVANCO_MS
  );
}
