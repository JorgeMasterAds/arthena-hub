import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Plus, Smartphone, X } from 'lucide-react';
import { DICA_LIMITE_ABAS, podeFecharAba } from '../../nucleo/abas';
import type { ApiAbas, EstadoAbas } from '../../nucleo/abas';
import type { ApiInsta, Resultado } from '../../nucleo/tipos';
import { cn } from '../../../painel/lib/utils';
import { avisar } from '../../../painel/lib/avisos';
import { Button } from '../../../painel/componentes/ui/button';
import { pontePronta, resultadoSeguro } from '../ponte';

/** A ponte do painel com a parte das abas: o preload expõe as duas no mesmo window.arthenaInsta. */
type PonteComAbas = ApiInsta & { abas: ApiAbas };

/**
 * Barra fina (36 px) acima da área da conta: voltar, avançar, uma aba por página aberta e o botão de nova aba.
 * Mostra só as abas da conta ativa. O estado vem do processo principal, por evento.
 */
export function BarraDeAbas() {
  const [estado, setEstado] = useState<EstadoAbas | null>(null);

  useEffect(() => {
    if (!pontePronta()) return;
    const ponte = window.arthenaInsta as PonteComAbas;
    const cancelarEscuta = ponte.abas.aoMudarEstado((novo) => setEstado(novo));
    void resultadoSeguro(ponte.abas.estado()).then((r) => {
      if (r.ok) setEstado(r.dados);
      else avisar('erro', r.erro);
    });
    return cancelarEscuta;
  }, []);

  if (!pontePronta()) return null;
  const ponte = window.arthenaInsta as PonteComAbas;
  const abas = estado?.abas ?? [];

  /** Envia o pedido. Se o processo principal recusar, mostra o motivo. O estado novo chega pelo evento. */
  async function pedir(acao: () => Promise<Resultado>) {
    const r = await resultadoSeguro(acao());
    if (!r.ok) avisar('erro', r.erro);
  }

  return (
    <div
      data-testid="abas-barra"
      className="flex h-screen w-full items-center gap-1.5 border-b border-border bg-background px-1.5 text-foreground"
    >
      <Button
        variante="fantasma"
        tamanho="icone"
        className="size-7"
        data-testid="aba-voltar"
        aria-label="Voltar"
        title="Voltar"
        disabled={!estado?.podeVoltar}
        onClick={() => void pedir(() => ponte.abas.voltar())}
      >
        <ArrowLeft />
      </Button>
      <Button
        variante="fantasma"
        tamanho="icone"
        className="size-7"
        data-testid="aba-avancar"
        aria-label="Avançar"
        title="Avançar"
        disabled={!estado?.podeAvancar}
        onClick={() => void pedir(() => ponte.abas.avancar())}
      >
        <ArrowRight />
      </Button>

      <div
        role="tablist"
        aria-label="Abas da conta"
        className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
      >
        {abas.map((aba, indice) => {
          const posicao = indice + 1;
          const ativa = aba.id === estado?.ativaId;
          return (
            <div
              key={aba.id}
              className={cn(
                'flex h-7 w-auto min-w-[72px] max-w-[130px] shrink-0 items-center rounded-[var(--radius)] border text-[12px]',
                ativa
                  ? 'border-border bg-secondary font-medium text-foreground'
                  : 'border-transparent text-muted-foreground hover:bg-secondary/50',
              )}
            >
              <button
                type="button"
                data-testid={`aba-item-${posicao}`}
                aria-current={ativa ? 'page' : undefined}
                title={aba.celular ? `Modo celular: ${aba.titulo}` : aba.titulo}
                onClick={() => void pedir(() => ponte.abas.ativar(aba.id))}
                className="flex min-w-0 flex-1 items-center gap-1 rounded-[var(--radius)] px-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {aba.celular ? <Smartphone className="size-3 shrink-0" aria-label="Modo celular" /> : null}
                <span className="min-w-0 truncate">{aba.titulo}</span>
              </button>
              {podeFecharAba(aba.id) ? (
                <button
                  type="button"
                  data-testid={`aba-fechar-${posicao}`}
                  aria-label={`Fechar aba ${aba.titulo}`}
                  title="Fechar aba"
                  onClick={() => void pedir(() => ponte.abas.fechar(aba.id))}
                  className="mr-1 inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full outline-none hover:bg-background focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      <span className="inline-flex shrink-0" title={estado?.podeAbrirNova === false ? DICA_LIMITE_ABAS : 'Nova aba'}>
        <Button
          variante="fantasma"
          tamanho="icone"
          className="size-7"
          data-testid="aba-nova"
          aria-label="Nova aba"
          disabled={!estado?.podeAbrirNova}
          onClick={() => void pedir(() => ponte.abas.nova())}
        >
          <Plus />
        </Button>
      </span>
      <span
        className="inline-flex shrink-0"
        title={
          estado?.podeAbrirNova === false
            ? DICA_LIMITE_ABAS
            : 'Modo celular: abre o Instagram como no celular (criar story, câmera)'
        }
      >
        <Button
          variante="fantasma"
          tamanho="icone"
          className="size-7"
          data-testid="aba-nova-celular"
          aria-label="Nova aba em Modo celular"
          disabled={!estado?.podeAbrirNova}
          onClick={() => void pedir(() => ponte.abas.novaCelular())}
        >
          <Smartphone />
        </Button>
      </span>
    </div>
  );
}
