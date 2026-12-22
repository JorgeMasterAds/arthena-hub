import { useEffect, useRef, useState } from 'react';
import type { CampoLead, FichaLead, LeadCrm, SituacaoLeadDaConversa, TipoCampoLead } from '../../../core/tipos';
import { avisar } from '../../lib/avisos';
import { resultadoSeguro } from '../../ponte';
import { CampoTexto } from '../CampoTexto';
import { EstadoErro } from '../Estados';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { SkeletonLinhas } from './EstadosCrm';

/** Valor que representa "sem valor" no Select, porque o Radix não aceita texto vazio como opção. */
const SEM_VALOR = '__sem_valor__';

/** Tipo de entrada do navegador para cada tipo de campo. Marcado e seleção têm controle próprio. */
const TIPO_DA_ENTRADA: Record<TipoCampoLead, string> = {
  texto: 'text',
  longo: 'text',
  numero: 'text',
  moeda: 'text',
  data: 'date',
  datahora: 'datetime-local',
  selecao: 'text',
  multipla: 'text',
  marcado: 'checkbox',
  link: 'url',
  telefone: 'tel',
  email: 'email',
};

function dicaDoCampo(tipo: TipoCampoLead): string {
  if (tipo === 'moeda') return 'R$ 0,00';
  if (tipo === 'numero') return '0';
  if (tipo === 'multipla') return 'Separe os itens por vírgula';
  if (tipo === 'link') return 'https://';
  return '';
}

interface PropsControleDoCampo {
  campo: CampoLead;
  valor: string;
  desabilitado: boolean;
  onChange(valor: string): void;
}

/** Controle de um campo do lead, conforme o tipo: texto, número, data, seleção ou marcação. */
function ControleDoCampo({ campo, valor, desabilitado, onChange }: PropsControleDoCampo) {
  const id = `campo-lead-${campo.nome}`;
  const testid = `campo-lead-${campo.nome}`;

  if (campo.tipo === 'marcado') {
    return (
      <div className="flex items-center gap-2 pt-1">
        <Checkbox
          id={id}
          data-testid={testid}
          checked={valor === 'sim'}
          disabled={desabilitado}
          onCheckedChange={(marcado) => onChange(marcado === true ? 'sim' : 'nao')}
        />
        <Label htmlFor={id}>{campo.rotulo}</Label>
      </div>
    );
  }

  if (campo.tipo === 'longo') {
    return (
      <CampoTexto
        id={id}
        data-testid={testid}
        rotulo={campo.rotulo}
        valor={valor}
        multilinha
        maxLength={2000}
        desabilitado={desabilitado}
        onChange={onChange}
      />
    );
  }

  if (campo.tipo === 'selecao') {
    return (
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>{campo.rotulo}</Label>
        <Select
          value={valor === '' ? SEM_VALOR : valor}
          disabled={desabilitado}
          onValueChange={(escolhido) => onChange(escolhido === SEM_VALOR ? '' : escolhido)}
        >
          <SelectTrigger id={id} data-testid={testid}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={SEM_VALOR}>Sem valor</SelectItem>
            {campo.opcoes.map((opcao) => (
              <SelectItem key={opcao} value={opcao}>
                {opcao}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{campo.rotulo}</Label>
      <Input
        id={id}
        data-testid={testid}
        type={TIPO_DA_ENTRADA[campo.tipo]}
        inputMode={campo.tipo === 'numero' || campo.tipo === 'moeda' ? 'decimal' : undefined}
        placeholder={dicaDoCampo(campo.tipo)}
        value={valor}
        disabled={desabilitado}
        maxLength={200}
        onChange={(evento) => onChange(evento.target.value)}
      />
    </div>
  );
}

function valoresIniciais(campos: CampoLead[]): Record<string, string> {
  return Object.fromEntries(campos.map((campo) => [campo.nome, campo.valor]));
}

interface PropsCamposDoLead {
  contaId: string;
  leadId: string;
  campos: CampoLead[];
  /** Recebe a ficha atualizada depois de gravar no Nexus. */
  onSalvo(ficha: FichaLead): void;
}

/**
 * Dados do lead (campos personalizados do Nexus), editáveis. Só grava os campos que mudaram, pelo botão Salvar.
 * Texto vazio apaga o valor no Nexus. Erro de formato aparece como aviso com o nome do campo.
 */
export function CamposDoLead({ contaId, leadId, campos, onSalvo }: PropsCamposDoLead) {
  const [rascunho, setRascunho] = useState<Record<string, string>>(() => valoresIniciais(campos));
  const [salvando, setSalvando] = useState(false);

  // Depois de uma gravação a ficha volta com os valores do Nexus; a tela acompanha. Só zera o rascunho quando o
  // conteúdo muda (outro lead ou valores novos), não quando a lista chega como um array novo com os mesmos dados.
  const assinatura = `${leadId}\u0002${campos.map((campo) => `${campo.nome}\u0001${campo.valor}`).join('\u0002')}`;
  const camposRef = useRef(campos);
  camposRef.current = campos;
  useEffect(() => {
    setRascunho(valoresIniciais(camposRef.current));
  }, [assinatura]);

  const alterados = campos.filter((campo) => (rascunho[campo.nome] ?? '') !== campo.valor);

  async function salvar(): Promise<void> {
    if (salvando || alterados.length === 0) return;
    const valores = Object.fromEntries(alterados.map((campo) => [campo.nome, rascunho[campo.nome] ?? '']));
    setSalvando(true);
    const resultado = await resultadoSeguro(window.arthenaZap.crm.salvarCampos(contaId, leadId, valores));
    setSalvando(false);
    if (!resultado.ok) {
      avisar('erro', resultado.erro);
      return;
    }
    onSalvo(resultado.dados);
    avisar('sucesso', 'Dados do lead salvos no Nexus.');
  }

  if (campos.length === 0) {
    return <p className="text-[12.5px] text-muted-foreground">Este projeto ainda não tem campos personalizados no Nexus.</p>;
  }

  return (
    <form
      className="flex flex-col gap-3"
      data-testid="campos-do-lead"
      onSubmit={(evento) => {
        evento.preventDefault();
        void salvar();
      }}
    >
      <div className="grid gap-3">
        {campos.map((campo) => (
          <ControleDoCampo
            key={campo.nome}
            campo={campo}
            valor={rascunho[campo.nome] ?? ''}
            desabilitado={salvando}
            onChange={(valor) => setRascunho((atual) => ({ ...atual, [campo.nome]: valor }))}
          />
        ))}
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] text-muted-foreground">
          {alterados.length === 0 ? 'Nada alterado' : `${alterados.length} alterado${alterados.length > 1 ? 's' : ''}`}
        </span>
        <Button
          type="submit"
          variante="primario"
          tamanho="pequeno"
          carregando={salvando}
          disabled={alterados.length === 0}
          data-testid="campos-do-lead-salvar"
        >
          Salvar dados
        </Button>
      </div>
    </form>
  );
}

/** Passos para deixar o CRM pronto e escolher o projeto deste número, na ordem da tela de Configurações. */
const PASSOS_CRM = [
  'Abra Configurações > Integrações.',
  'No cartão CRM, clique em Conectar.',
  'Escolha o projeto deste número e clique em Salvar.',
];

/** Motivo em uma frase para as duas situações que pedem configuração do CRM. */
const MOTIVO_SEM_CRM: Partial<Record<SituacaoLeadDaConversa, string>> = {
  'sem-configuracao': 'O CRM ainda não está configurado.',
  'sem-projeto': 'Esta conta ainda não tem projeto no CRM.',
};

interface PropsDadosDoLeadDaConversa {
  contaId: string;
}

/**
 * Dados do lead do contato com a conversa aberta, para a aba Notas. Busca o lead da conversa e a ficha completa.
 * Quando não há lead no CRM, mostra o motivo em texto, sem erro.
 */
export function DadosDoLeadDaConversa({ contaId }: PropsDadosDoLeadDaConversa) {
  const [ficha, setFicha] = useState<FichaLead | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [situacaoSemLead, setSituacaoSemLead] = useState<SituacaoLeadDaConversa | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [tentativa, setTentativa] = useState(0);
  const [abrindoConfig, setAbrindoConfig] = useState(false);

  useEffect(() => {
    let cancelado = false;
    setCarregando(true);
    setErro(null);
    setAviso(null);
    setSituacaoSemLead(null);
    void (async () => {
      const achado = await resultadoSeguro(window.arthenaZap.crm.leadDaConversa(contaId));
      if (cancelado) return;
      if (!achado.ok) {
        setErro(achado.erro);
        setCarregando(false);
        return;
      }
      const lead: LeadCrm | null = achado.dados.situacao === 'encontrado' ? achado.dados.lead : null;
      if (lead === null) {
        setFicha(null);
        setAviso(achado.dados.mensagem);
        setSituacaoSemLead(achado.dados.situacao);
        setCarregando(false);
        return;
      }
      const dados = await resultadoSeguro(window.arthenaZap.crm.ficha(contaId, lead.id));
      if (cancelado) return;
      if (dados.ok) {
        setFicha(dados.dados);
      } else {
        setErro(dados.erro);
      }
      setCarregando(false);
    })();
    return () => {
      cancelado = true;
    };
  }, [contaId, tentativa]);

  const motivoSemCrm = situacaoSemLead === null ? null : (MOTIVO_SEM_CRM[situacaoSemLead] ?? null);

  async function abrirConfiguracoes(): Promise<void> {
    setAbrindoConfig(true);
    const resultado = await resultadoSeguro(window.arthenaZap.painel.abrirConfiguracoes());
    setAbrindoConfig(false);
    if (!resultado.ok) avisar('erro', resultado.erro);
  }

  return (
    <section className="flex flex-col gap-3" data-testid="dados-do-lead">
      <h3 className="text-[13px] font-semibold tracking-[-0.01em]">Dados do lead</h3>
      {carregando ? <SkeletonLinhas linhas={3} /> : null}
      {!carregando && erro !== null ? (
        <EstadoErro mensagem={erro} onTentar={() => setTentativa((numero) => numero + 1)} testid="dados-do-lead-erro" />
      ) : null}
      {!carregando && erro === null && ficha === null && motivoSemCrm !== null ? (
        <div className="flex flex-col gap-3" data-testid="dados-do-lead-sem-crm">
          <p className="text-[12.5px] text-muted-foreground">{motivoSemCrm}</p>
          <ol className="list-decimal space-y-1 pl-5 text-[12.5px] leading-relaxed text-muted-foreground">
            {PASSOS_CRM.map((passo) => (
              <li key={passo}>{passo}</li>
            ))}
          </ol>
          <Button
            variante="secundario"
            tamanho="pequeno"
            className="self-start"
            carregando={abrindoConfig}
            onClick={() => void abrirConfiguracoes()}
            data-testid="dados-do-lead-abrir-configuracoes"
          >
            Abrir Configurações
          </Button>
        </div>
      ) : null}
      {!carregando && erro === null && ficha === null && motivoSemCrm === null ? (
        <p className="text-[12.5px] text-muted-foreground">{aviso ?? 'Este contato ainda não está no CRM.'}</p>
      ) : null}
      {!carregando && erro === null && ficha !== null ? (
        <CamposDoLead contaId={contaId} leadId={ficha.id} campos={ficha.campos} onSalvo={setFicha} />
      ) : null}
    </section>
  );
}
