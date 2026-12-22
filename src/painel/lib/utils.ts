import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Junta classes e resolve conflitos do Tailwind (o último valor vence). Base de todos os componentes shadcn. */
export function cn(...entradas: ClassValue[]): string {
  return twMerge(clsx(entradas));
}
