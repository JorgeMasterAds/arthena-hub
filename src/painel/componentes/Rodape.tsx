import { ASSINATURA_APP, INSTAGRAM_AUTOR } from '../../core/marca';
import { avisar } from '../lib/avisos';
import { resultadoSeguro } from '../ponte';

export function Rodape() {
  async function abrirInstagram() {
    const r = await resultadoSeguro(window.arthenaZap.app.abrirInstagram());
    if (!r.ok) avisar('erro', r.erro);
  }

  async function abrirSobre() {
    const r = await resultadoSeguro(window.arthenaZap.app.abrirSobre());
    if (!r.ok) avisar('erro', r.erro);
  }

  return (
    <footer
      data-testid="rodape"
      className="vidro flex shrink-0 flex-wrap items-center justify-center gap-x-2 gap-y-1 border-t border-border px-3 py-2 text-[11.5px] text-muted-foreground"
    >
      <span className="break-words">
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
      </span>
      <span aria-hidden="true">·</span>
      <button
        type="button"
        data-testid="botao-sobre"
        onClick={() => void abrirSobre()}
        className="cursor-pointer rounded-sm underline underline-offset-2 transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        Sobre
      </button>
    </footer>
  );
}
