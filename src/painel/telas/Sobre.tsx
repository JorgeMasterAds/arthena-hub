import { useEffect, useState } from 'react';
import { Info } from 'lucide-react';
import { ASSINATURA_APP, INSTAGRAM_AUTOR, NOME_APP } from '../../core/marca';
import type { InfoApp } from '../../core/tipos';
import { MarcaArthena } from '../componentes/Marca';
import { TituloBrilho } from '../componentes/efeitos/titulo-brilho';
import { Button } from '../componentes/ui/button';
import { Skeleton } from '../componentes/ui/skeleton';
import { MENSAGEM_SEM_PONTE, pontePronta, resultadoSeguro } from '../ponte';

/** Janela "Sobre": aberta com ?tela=sobre, sem o painel em volta. Não usa o aviso de rodapé. */
export function TelaSobre() {
  const [info, setInfo] = useState<InfoApp | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!pontePronta()) return;
    let ativo = true;
    void resultadoSeguro(window.arthenaZap.app.info()).then((r) => {
      if (!ativo) return;
      if (r.ok) setInfo(r.dados);
      else setErro(r.erro);
    });
    return () => {
      ativo = false;
    };
  }, []);

  async function abrirInstagram() {
    const r = await resultadoSeguro(window.arthenaZap.app.abrirInstagram());
    if (!r.ok) setErro(r.erro);
  }

  if (!pontePronta()) {
    return (
      <section className="flex h-screen flex-col gap-3 bg-background p-6 text-foreground" data-testid="tela-sobre">
        <p role="alert" className="rounded-[var(--radius)] border border-border bg-destructive/8 px-3 py-2.5 text-[12.5px] text-destructive">
          {MENSAGEM_SEM_PONTE}
        </p>
      </section>
    );
  }

  return (
    <section
      className="flex h-screen flex-col gap-4 overflow-y-auto bg-background p-6 text-foreground"
      data-testid="tela-sobre"
      aria-labelledby="titulo-sobre"
    >
      <div className="flex items-center gap-4">
        <MarcaArthena className="size-20 drop-shadow-[0_8px_22px_rgba(37,211,102,0.3)]" />
        <h1 id="titulo-sobre" className="text-[20px] leading-tight font-semibold tracking-[-0.02em]">
          <TituloBrilho>{NOME_APP}</TituloBrilho>
        </h1>
      </div>

      {info ? (
        <div className="flex flex-col gap-1.5 text-[13px]">
          <p className="tabular-nums">Versão {info.versao}</p>
          <p>
            {ASSINATURA_APP} (
            <button
              type="button"
              data-testid="link-instagram"
              onClick={() => void abrirInstagram()}
              className="cursor-pointer rounded-sm underline underline-offset-2 transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {INSTAGRAM_AUTOR}
            </button>
            )
          </p>
          <p className="text-muted-foreground">Plataforma: {info.plataforma}</p>
        </div>
      ) : null}

      {!info && !erro ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="h-3 w-2/3" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      ) : null}

      <p className="flex gap-2 text-[13px] leading-relaxed text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>Notas, áudios, assistente e respostas prontas para o WhatsApp Web. Seus dados ficam neste computador.</span>
      </p>

      <p className="text-[12px] leading-relaxed text-muted-foreground" data-testid="aviso-afiliacao">
        Não é afiliado ao WhatsApp nem à Meta.
      </p>

      {erro ? (
        <p role="alert" className="rounded-[var(--radius)] border border-border bg-destructive/8 px-3 py-2.5 text-[12.5px] text-destructive">
          {erro}
        </p>
      ) : null}

      <div className="mt-auto flex flex-wrap items-center gap-2">
        <Button variante="secundario" onClick={() => window.close()}>
          Fechar
        </Button>
      </div>
    </section>
  );
}
