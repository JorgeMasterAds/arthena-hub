import { toast } from 'sonner';

export type TipoAviso = 'sucesso' | 'erro' | 'info';

/** Mostra um aviso curto no rodapé do painel. Sucesso e erro usam cores e papéis de leitura próprios. */
export function avisar(tipo: TipoAviso, texto: string): void {
  if (tipo === 'sucesso') toast.success(texto);
  else if (tipo === 'erro') toast.error(texto);
  else toast.info(texto);
}
