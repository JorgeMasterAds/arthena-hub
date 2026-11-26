import iconeApp from '../../desktop/recursos/icon.png';
import { NOME_APP } from '../../core/marca';
import { cn } from '../lib/utils';

interface PropsMarcaArthena {
  /** Classes extras. Sem `tamanho`, o padrão é `size-6`. */
  className?: string;
  /** Lado em pixels. Quando omitido, o tamanho vem das classes. */
  tamanho?: number;
  /** Decorativa por padrão: fica fora da leitura de tela. Com `false`, é anunciada com o nome do app. */
  decorativo?: boolean;
}

/**
 * Marca do Arthena Hub: o ícone real do app (src/desktop/recursos/icon.png, o mesmo build/icon.png
 * que o instalador usa). Não é desenhada à mão: trocar o ícone do app troca a marca aqui também.
 */
export function MarcaArthena({ className, tamanho, decorativo = true }: PropsMarcaArthena) {
  return (
    <img
      src={iconeApp}
      alt={decorativo ? '' : NOME_APP}
      aria-hidden={decorativo ? true : undefined}
      width={tamanho}
      height={tamanho}
      draggable={false}
      className={cn('shrink-0', tamanho === undefined && 'size-6', className)}
    />
  );
}
