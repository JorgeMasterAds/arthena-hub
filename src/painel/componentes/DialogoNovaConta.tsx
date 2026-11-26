import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  LIMITE_NOME_CONTA,
  nomeParaNovaConta,
  plataformaDaConta,
  validarNomeConta,
} from '../../core/contas';
import { NOME_PADRAO_TELEGRAM } from '../../core/telegram';
import type { Conta, EstadoPainel, PlataformaConta } from '../../core/tipos';
import { cn } from '../lib/utils';
import { avisar } from '../lib/avisos';
import { resultadoSeguro } from '../ponte';
import { CampoTexto } from './CampoTexto';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Label } from './ui/label';

export interface DialogoNovaContaProps {
  aberto: boolean;
  contas: Conta[];
  onFechar: () => void;
  onConectada: (estado: EstadoPainel) => void;
}

function IconeWhatsapp({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.04 2c-5.46 0-9.91 4.45-9.91 9.91 0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0 0 12.04 2zm.01 1.67c4.54 0 8.24 3.7 8.24 8.24 0 2.2-.86 4.27-2.42 5.82a8.188 8.188 0 0 1-5.82 2.42c-1.42 0-2.81-.37-4.04-1.07l-.29-.17-3.11.82.83-3.03-.19-.3a8.16 8.16 0 0 1-1.25-4.48c0-4.54 3.7-8.24 8.24-8.24zm4.52 11.64c-.25-.13-1.47-.72-1.7-.81-.23-.08-.39-.13-.56.13-.17.25-.64.81-.79.97-.14.17-.29.19-.54.06-.25-.13-1.06-.39-2.02-1.25-.75-.67-1.26-1.5-1.41-1.75-.15-.25-.02-.39.11-.51.11-.11.25-.29.38-.44.13-.15.17-.25.25-.42.08-.17.04-.32-.02-.44-.06-.13-.56-1.35-.77-1.85-.2-.49-.41-.42-.56-.43h-.48c-.17 0-.44.06-.67.31-.23.25-.87.85-.87 2.08 0 1.22.89 2.41 1.02 2.58.13.17 1.76 2.68 4.26 3.76.59.26 1.06.41 1.42.53.6.19 1.15.16 1.58.1.48-.07 1.47-.6 1.68-1.18.21-.58.21-1.08.15-1.18-.06-.11-.23-.17-.48-.29z" />
    </svg>
  );
}

function IconeInstagram({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
    </svg>
  );
}

function IconeTelegram({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M22 2 2 9l8.2 3.4L13.6 22 22 2Z" />
    </svg>
  );
}

function sugerirNomeInstagram(contas: Conta[]): string {
  const existentes = new Set(contas.filter((c) => c.plataforma === 'instagram').map((c) => c.nome.toLowerCase()));
  if (!existentes.has('instagram')) return 'Instagram';
  let n = 2;
  while (existentes.has(`instagram ${n}`)) n += 1;
  return `Instagram ${n}`;
}

export function DialogoNovaConta({ aberto, contas, onFechar, onConectada }: DialogoNovaContaProps) {
  const [criando, setCriando] = useState(false);

  return (
    <Dialog
      open={aberto}
      onOpenChange={(proximo) => {
        if (!proximo && !criando) onFechar();
      }}
    >
      <DialogContent>
        {aberto ? (
          <FormularioNovaConta
            contas={contas}
            criando={criando}
            onCriando={setCriando}
            onFechar={onFechar}
            onConectada={onConectada}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

interface FormularioNovaContaProps {
  contas: Conta[];
  criando: boolean;
  onCriando: (valor: boolean) => void;
  onFechar: () => void;
  onConectada: (estado: EstadoPainel) => void;
}

function FormularioNovaConta({ contas, criando, onCriando, onFechar, onConectada }: FormularioNovaContaProps) {
  const [plataforma, setPlataforma] = useState<PlataformaConta>('whatsapp');
  const [nome, setNome] = useState(() => nomeParaNovaConta(contas.filter((c) => plataformaDaConta(c) === 'whatsapp')));
  const [erroNome, setErroNome] = useState<string | null>(null);

  function trocarPlataforma(nova: PlataformaConta) {
    setPlataforma(nova);
    setErroNome(null);
    if (nova === 'instagram') {
      setNome(sugerirNomeInstagram(contas));
    } else if (nova === 'telegram') {
      setNome(nomeParaNovaConta(contas.filter((c) => plataformaDaConta(c) === 'telegram'), NOME_PADRAO_TELEGRAM));
    } else {
      setNome(nomeParaNovaConta(contas.filter((c) => plataformaDaConta(c) === 'whatsapp')));
    }
  }

  async function conectar(evento: FormEvent) {
    evento.preventDefault();
    if (criando) return;
    const validacao = validarNomeConta(nome);
    if (!validacao.ok) {
      setErroNome(validacao.erro);
      return;
    }
    onCriando(true);
    // Cor e foto não se escolhem aqui: a cor vem sozinha e a foto é a do perfil conectado.
    const r = await resultadoSeguro(window.arthenaZap.contas.criar({ nome: validacao.nome, plataforma }));
    onCriando(false);
    if (r.ok) {
      onConectada(r.dados);
      onFechar();
      const msg = plataforma === 'instagram'
        ? 'Conta do Instagram adicionada. Agora é só entrar pelo navegador ao lado.'
        : plataforma === 'telegram'
          ? 'Conta do Telegram adicionada. Agora é só entrar pela página ao lado.'
          : 'Número conectado. Agora é só ler o QR code com o celular do outro número.';
      avisar('sucesso', msg);
      return;
    }
    if (r.codigo === 'NOME_INVALIDO') setErroNome(r.erro);
    else avisar('erro', r.erro);
  }

  const ehInsta = plataforma === 'instagram';
  const ehTelegram = plataforma === 'telegram';

  return (
    <form onSubmit={(evento) => void conectar(evento)} className="flex flex-col gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>
          {ehInsta ? 'Conectar perfil do Instagram' : ehTelegram ? 'Conectar conta do Telegram' : 'Conectar outro número do WhatsApp'}
        </DialogTitle>
        <DialogDescription>
          {ehInsta
            ? 'Abre uma área isolada do Instagram. Depois é só fazer login na sua conta.'
            : ehTelegram
              ? 'Vai abrir o Telegram Web numa área isolada. Depois é só entrar com o QR code ou pelo telefone, na própria página.'
              : 'Vai abrir um WhatsApp novo. Depois é só ler o QR code com o celular do outro número.'}
        </DialogDescription>
      </DialogHeader>

      {/* Seletor de Plataforma */}
      <div className="flex flex-col gap-2">
        <Label>Plataforma</Label>
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={criando}
            onClick={() => trocarPlataforma('whatsapp')}
            className={cn(
              'flex flex-col items-center justify-center gap-1.5 rounded-lg border px-1 py-2.5 text-[13px] font-medium transition-all outline-none',
              plataforma === 'whatsapp'
                ? 'border-emerald-500 bg-emerald-500/10 text-emerald-400 ring-2 ring-emerald-500/40'
                : 'border-border bg-secondary/30 text-muted-foreground hover:bg-secondary/60'
            )}
          >
            <IconeWhatsapp className="size-4.5 text-emerald-400" />
            <span>WhatsApp</span>
          </button>
          <button
            type="button"
            disabled={criando}
            onClick={() => trocarPlataforma('instagram')}
            className={cn(
              'flex flex-col items-center justify-center gap-1.5 rounded-lg border px-1 py-2.5 text-[13px] font-medium transition-all outline-none',
              plataforma === 'instagram'
                ? 'border-pink-500 bg-pink-500/10 text-pink-400 ring-2 ring-pink-500/40'
                : 'border-border bg-secondary/30 text-muted-foreground hover:bg-secondary/60'
            )}
          >
            <IconeInstagram className="size-4.5 text-pink-400" />
            <span>Instagram</span>
          </button>
          <button
            type="button"
            disabled={criando}
            onClick={() => trocarPlataforma('telegram')}
            className={cn(
              'flex flex-col items-center justify-center gap-1.5 rounded-lg border px-1 py-2.5 text-[13px] font-medium transition-all outline-none',
              plataforma === 'telegram'
                ? 'border-sky-500 bg-sky-500/10 text-sky-400 ring-2 ring-sky-500/40'
                : 'border-border bg-secondary/30 text-muted-foreground hover:bg-secondary/60'
            )}
          >
            <IconeTelegram className="size-4.5 text-sky-400" />
            <span>Telegram</span>
          </button>
        </div>
      </div>

      <CampoTexto
        id="nova-conta-nome"
        data-testid="campo-nome-nova-conta"
        rotulo={ehInsta ? 'Nome da conta (ex: @meuinsta ou Pessoal)' : ehTelegram ? 'Nome da conta' : 'Nome do número'}
        valor={nome}
        maxLength={LIMITE_NOME_CONTA}
        erro={erroNome}
        autoFocus
        desabilitado={criando}
        onChange={(valor) => {
          setNome(valor);
          setErroNome(null);
        }}
      />

      <DialogFooter>
        <Button variante="secundario" disabled={criando} onClick={onFechar} data-testid="cancelar-nova-conta">
          Cancelar
        </Button>
        <Button type="submit" variante="primario" carregando={criando} data-testid="confirmar-nova-conta">
          {criando ? 'Conectando…' : ehInsta ? 'Conectar Instagram' : ehTelegram ? 'Conectar Telegram' : 'Conectar número'}
        </Button>
      </DialogFooter>
    </form>
  );
}
