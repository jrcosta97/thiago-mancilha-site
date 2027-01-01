import { useMemo, useState } from 'react';
import { ArrowRight, CalendarDays, CalendarCheck, Check, Clock3, Users, Wallet, X, CircleCheck, UserCheck } from 'lucide-react';
import MetricGrid, { type MetricCardData } from './MetricGrid';
import { addDaysIso, expandAgenda, type AulaOcorrencia, type AulaStatus } from '@/lib/agenda-unificada';
import type { AgendamentosRow, AlunosRow, HorariosFixosRow } from '@/lib/supabase';

import { buildFinanceLedger, type FinanceItem } from '@/lib/finance-ledger';
import type { FaturasRow } from '@/lib/supabase';

type ResultadoAcao = Promise<void | boolean>;

export interface VisaoGeralProps {
  today: string;
  alunos: AlunosRow[];
  horarios: HorariosFixosRow[];
  agendamentos: AgendamentosRow[];
  horariosIndisponiveis: boolean;
  faturas: FaturasRow[];
  paymentSaving: boolean;
  onRequestPayment: (item: FinanceItem) => void;
  onAbrirAgenda: () => void;
  onAbrirLeads: () => void;
  onOpenStudent: (aluno: AlunosRow) => void;
  origemLabel: (origem: AlunosRow['origem']) => string;
  actionError?: string | null;
  onMarcar: (ocorrencia: AulaOcorrencia, status: AulaStatus) => ResultadoAcao;
  onRegistrarContato: (alunoId: string) => ResultadoAcao;
  welcomeLink: (aluno: AlunosRow) => string;
  onAbrirFinanceiro: () => void;
}

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dataCadastro = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
const statusAula: Record<AulaStatus, string> = {
  AGENDADO: 'Agendada', CONCLUIDO: 'Presença registrada', FALTOU: 'Faltou', CANCELADO: 'Cancelada',
};
const painel = 'admin-panel admin-enter min-w-0 rounded border border-white/10 bg-brand-surface p-4 sm:p-5';
const atalho = 'admin-shortcut inline-flex min-h-11 shrink-0 items-center gap-1 text-sm text-lime-300 hover:text-white';
const titulo = 'title-display text-2xl text-brand-ink';
const botao = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-sm border border-white/25 px-3 text-sm font-medium text-brand-ink hover:border-brand-blue-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-blue-text disabled:opacity-50';

export default function VisaoGeral({
  today, alunos, horarios, agendamentos, horariosIndisponiveis, faturas, actionError, paymentSaving,
  onMarcar, onRegistrarContato, welcomeLink, onAbrirFinanceiro, onRequestPayment,
  onAbrirAgenda, onAbrirLeads, onOpenStudent, origemLabel,
}: VisaoGeralProps) {
  const aulas = useMemo(() => expandAgenda({ alunos, horarios, agendamentos, from: today, to: today }),
    [alunos, horarios, agendamentos, today]);
  const totalAulas = aulas.filter(aula => aula.status !== 'CANCELADO').length;
  const concluidas = aulas.filter(aula => aula.status === 'CONCLUIDO').length;
  const ativos = alunos.filter(aluno => aluno.status === 'ATIVO');
  const competencia = today.slice(0, 7);
  const financeiro = useMemo(() => buildFinanceLedger(alunos, faturas, competencia, today),
    [alunos, faturas, competencia, today]);
  const limite = addDaysIso(today, 7);
  const pagamentos = financeiro.pendentes
    .filter(item => item.vencimento && item.vencimento <= limite)
    .sort((a, b) => (a.vencimento ?? '').localeCompare(b.vencimento ?? '') || a.aluno.nome.localeCompare(b.aluno.nome, 'pt-BR'));
  const aReceber = financeiro.pendentes.filter(item =>
    item.competencia === competencia || (item.vencimento && item.vencimento < today));
  const totalAReceber = aReceber.reduce((total, item) => total + item.valor, 0);
  const indicadores: MetricCardData[] = [
    { label: 'Aulas de hoje', value: horariosIndisponiveis ? 'Indisponível' : String(totalAulas), icon: CalendarDays,
      helper: horariosIndisponiveis ? 'Horários fixos indisponíveis' : `${concluidas} ${concluidas === 1 ? 'concluída' : 'concluídas'}` },
    { label: 'Alunos ativos', value: String(ativos.length), icon: Users, tone: 'violet', helper: `${ativos.filter(aluno => aluno.permuta).length} em permuta` },
    { label: 'A receber', value: moeda.format(totalAReceber), icon: Clock3, tone: 'amber', helper: 'Mês atual e atrasos anteriores' },
    { label: 'Recebido neste mês', value: moeda.format(financeiro.recebidoDaCompetencia), icon: Wallet, tone: 'green', helper: 'Da competência atual' },
  ];
  const permutas = useMemo(() => new Set(alunos.filter(aluno => aluno.permuta).map(aluno => aluno.id)), [alunos]);
  const leads = useMemo(() => alunos
    .filter(aluno => aluno.status === 'NOVO_LEAD' && !aluno.primeiro_contato_em)
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id)), [alunos]);
  const [salvando, setSalvando] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [erro, setErro] = useState('');

  async function salvar(chave: string, acao: () => ResultadoAcao, mensagem: string) {
    if (salvando) return;
    setSalvando(chave);
    setErro('');
    setFeedback('');
    try {
      if (await acao() !== false) setFeedback(mensagem);
    } catch {
      setErro('Não foi possível salvar o registro. Tente novamente.');
    } finally {
      setSalvando(null);
    }
  }

  return (
    <div className="space-y-4">
      {(actionError || erro) && <p role="alert" className="rounded-sm border border-red-400/40 bg-red-950/40 p-3 text-sm text-red-200">{actionError || erro}</p>}
      {feedback && <p role="status" className="rounded-sm border border-emerald-400/35 bg-emerald-950/30 p-3 text-sm text-emerald-200">{feedback}</p>}
      <MetricGrid cards={indicadores} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <section aria-labelledby="aulas-do-dia" className={painel + ' flex flex-col' + (aulas.length ? ' self-start' : '')}>
          <div className="flex items-center justify-between gap-2">
            <h2 id="aulas-do-dia" className={titulo}>Aulas de hoje</h2>
            <button type="button" className={atalho} onClick={onAbrirAgenda}>Ver agenda <ArrowRight size={16} aria-hidden="true" /></button>
          </div>
          {totalAulas > 0 && <div className="mt-2">
            <p className="text-sm text-brand-muted">{concluidas} de {totalAulas} {totalAulas === 1 ? 'aula concluída' : 'aulas concluídas'} {horariosIndisponiveis ? 'entre as aulas disponíveis' : ''}</p>
            <div aria-hidden="true" className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
              <div className="admin-progress h-full origin-left bg-brand-blue-text" style={{ transform: `scaleX(${concluidas / totalAulas})` }} />
            </div>
          </div>}
          {horariosIndisponiveis && <p role="alert" className="mt-4 text-sm text-amber-200">Horários fixos indisponíveis. A lista mostra as aulas já registradas.</p>}
          {aulas.length === 0
            ? <p className="admin-empty flex-1 flex-col justify-center text-center"><CalendarCheck size={36} aria-hidden="true" />{horariosIndisponiveis ? 'Nenhuma aula registrada para hoje.' : 'Nenhuma aula agendada para hoje.'}</p>
            : <ol className="mt-4 divide-y divide-white/10 border-t border-white/10">
              {aulas.map(aula => (
                <li key={aula.key} className="grid grid-cols-[3.75rem_minmax(0,1fr)] gap-2 py-4 last:pb-0">
                  <time dateTime={aula.instant} className="font-display text-xl font-bold leading-tight tabular-nums text-lime-300">{aula.time}</time>
                  <div className="min-w-0">
                    <h3 className="break-words font-semibold text-brand-ink">{aula.alunoNome}</h3>
                    <p key={aula.status} className="admin-enter mt-1 text-sm text-brand-muted">
                      {aula.origem === 'FIXO' ? 'Horário fixo' : 'Aula avulsa'} · {statusAula[aula.status]}
                      {permutas.has(aula.alunoId) && <span className="text-brand-ink"> · Permuta</span>}
                    </p>
                  </div>
                  {aula.status === 'AGENDADO' && <div className="col-span-2 flex flex-wrap gap-2 sm:col-start-2 sm:col-span-1">
                    <button type="button" className={botao} disabled={salvando !== null}
                      aria-label={`Registrar presença de ${aula.alunoNome} às ${aula.time}`}
                      onClick={() => void salvar(aula.key, () => onMarcar(aula, 'CONCLUIDO'), `Presença de ${aula.alunoNome} registrada.`)}>
                      <Check aria-hidden="true" className="h-4 w-4 text-emerald-300" />Presença
                    </button>
                    <button type="button" className={botao} disabled={salvando !== null}
                      aria-label={`Registrar falta de ${aula.alunoNome} às ${aula.time}`}
                      onClick={() => void salvar(aula.key, () => onMarcar(aula, 'FALTOU'), `Falta de ${aula.alunoNome} registrada.`)}>
                      <X aria-hidden="true" className="h-4 w-4" />Falta
                    </button>
                    {salvando === aula.key && <span role="status" className="self-center text-sm text-brand-muted">Salvando…</span>}
                  </div>}
                </li>
              ))}
            </ol>}
        </section>
        <div className="grid content-start gap-4">
          <section aria-labelledby="pagamentos-pendentes" className={painel}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="pagamentos-pendentes" className={titulo}>Pagamentos pendentes</h2>
              <button type="button" className={atalho} onClick={onAbrirFinanceiro}>Ver financeiro <ArrowRight size={16} aria-hidden="true" /></button>
            </div>
            {pagamentos.length === 0 ? <p className="admin-empty"><CircleCheck aria-hidden="true" size={22} />Nenhum vencimento em atraso ou nos próximos sete dias.</p> : (
              <ul className="mt-4 divide-y divide-white/10 border-t border-white/10">
                {pagamentos.slice(0, 5).map(item => {
                  const vencimento = item.vencimento!;
                  const situacao = vencimento < today ? 'Vencida' : vencimento === today ? 'Vence hoje' : 'A vencer';
                  return <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3 last:pb-0">
                    <div className="min-w-0 break-words">
                      <h3 className="font-semibold text-brand-ink">{item.aluno.nome}</h3>
                      <p className={vencimento <= today ? "text-sm text-amber-300" : "text-sm text-brand-muted"}>{situacao} · <time dateTime={vencimento}>{vencimento.split('-').reverse().join('/')}</time></p>
                      <p className="mt-1 font-display text-xl font-bold tabular-nums">{moeda.format(item.valor)}</p>
                    </div>
                    <button type="button" className={botao + " bg-brand-blue hover:bg-brand-blue-hover"} disabled={paymentSaving}
                      aria-label={`Dar baixa de ${item.aluno.nome}, competência ${item.competencia}`}
                      onClick={() => onRequestPayment(item)}>Dar baixa</button>
                  </li>;
                })}
              </ul>
            )}
          </section>
          <section aria-labelledby="primeiro-contato" className={painel}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="primeiro-contato" className={titulo}>Novos interessados</h2>
              <button type="button" className={atalho} onClick={onAbrirLeads}>Ver todos <ArrowRight size={16} aria-hidden="true" /></button>
            </div>
            {leads.length === 0 ? <p className="admin-empty"><UserCheck aria-hidden="true" size={22} />Nenhum lead aguardando o primeiro contato.</p> : <>
              <p className="mt-1 text-sm text-brand-muted">{leads.length} {leads.length === 1 ? 'pessoa na fila' : 'pessoas na fila'}, por ordem de chegada.</p>
              <ol className="mt-4 divide-y divide-white/10 border-t border-white/10">
                {leads.slice(0, 3).map(lead => {
                  const link = welcomeLink(lead);
                  return <li key={lead.id} className="space-y-2 py-3 last:pb-0">
                    <h3 className="break-words font-semibold text-brand-ink">{lead.nome}</h3>
                    <p className="text-sm text-brand-muted">{origemLabel(lead.origem)}{Number.isFinite(Date.parse(lead.created_at)) && <> · <time dateTime={lead.created_at}>{dataCadastro.format(new Date(lead.created_at))}</time></>}</p>
                    <div className="flex flex-wrap gap-2">
                      {link && <a className={botao} href={link} target="_blank" rel="noopener noreferrer" aria-label={`Abrir WhatsApp de ${lead.nome}`}>Abrir WhatsApp</a>}
                      <button type="button" className={botao} onClick={() => onOpenStudent(lead)}>Ver ficha</button>
                      <button type="button" className={botao} disabled={salvando !== null}
                        aria-label={`Registrar primeiro contato com ${lead.nome}`}
                        onClick={() => void salvar(lead.id, () => onRegistrarContato(lead.id), `Primeiro contato com ${lead.nome} registrado.`)}>
                        {salvando === lead.id ? 'Salvando…' : 'Registrar contato'}
                      </button>
                    </div>
                  </li>;
                })}
              </ol>
            </>}
          </section>
        </div>
      </div>
    </div>
  );
}
