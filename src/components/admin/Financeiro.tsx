import { useMemo, useState } from 'react';
import { Clock3, CalendarDays, Wallet } from 'lucide-react';
import MetricGrid from './MetricGrid';
import type { AlunosRow, FaturasRow } from '@/lib/supabase';
import { buildFinanceLedger, validPaymentDate, type FinanceFilter, type FinanceItem } from '@/lib/finance-ledger';
import { formatAgendaDateTime } from '@/lib/agenda-dates';
import { buildWhatsAppLink } from '@/services/sheet-sync';
import { PIX_KEY } from '@/lib/contact';

const money = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const today = () => formatAgendaDateTime(new Date().toISOString()).date;
const dateBR = (value: string | null) => value ? value.split('-').reverse().join('/') : 'Não informada';
const control = 'min-h-11 rounded-sm border border-white/25 bg-brand-bg px-3 text-sm text-brand-ink';

export function Financeiro({ alunos, faturas, searchTerm, filter, setFilter, onRequestPayment, onOpenStudent }: {
  alunos: AlunosRow[]; faturas: FaturasRow[]; searchTerm: string; filter: FinanceFilter;
  setFilter: (filter: FinanceFilter) => void; onRequestPayment: (item: FinanceItem) => void; onOpenStudent: (aluno: AlunosRow) => void;
}) {
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const ledger = useMemo(() => buildFinanceLedger(alunos, faturas, month, today()), [alunos, faturas, month]);
  const rows = ledger[filter].filter(item => `${item.aluno.nome} ${item.aluno.whatsapp}`.toLocaleLowerCase('pt-BR').includes(searchTerm.trim().toLocaleLowerCase('pt-BR')));
  const labels = { receber: 'A receber', entradas: 'Entradas', atrasos: 'Todos os atrasos' } as const;
  return <section className="space-y-4" aria-label="Financeiro">
    <label className="block text-sm text-brand-muted">Mês de consulta <input aria-label="Mês de consulta" type="month" value={month} onChange={e => setMonth(e.target.value)} className={`${control} ml-2`} /></label>
    <MetricGrid cards={[
      { label: 'Entrou no mês', value: money(ledger.recebido), icon: Wallet, tone: 'green' },
      { label: 'Previsto no mês', value: money(ledger.previsto), icon: CalendarDays },
      { label: 'Em aberto no mês', value: money(ledger.emAberto), icon: Clock3, tone: 'amber' },
    ]} />
    <div className="flex flex-wrap gap-2">{(Object.keys(labels) as FinanceFilter[]).map(key => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={`${control} ${filter === key ? '!border-brand-blue !bg-brand-blue text-white' : ''}`}>{labels[key]}</button>)}</div>
    <div key={filter + month} className="admin-enter admin-list rounded border border-white/10 bg-brand-surface p-4 sm:p-5"><h2 className="title-display mb-3 text-2xl">{labels[filter]}</h2>
      {rows.length === 0 ? <p className="mt-4 text-sm text-brand-muted">Nenhum lançamento encontrado.</p> : <ul>{rows.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 py-4"><div><p className="font-semibold">{item.aluno.nome} · {money(item.valor)}</p><p className="mt-1 text-sm text-brand-muted">Referência {item.competencia || 'não informada'} · vencimento {dateBR(item.vencimento)}{item.pagamento && ` · recebido em ${dateBR(item.pagamento)}`}</p></div><div className="flex flex-wrap gap-2"><button type="button" className={control} onClick={() => onOpenStudent(item.aluno)}>Ver ficha</button>{filter !== 'entradas' && <a className={`${control} inline-flex items-center`} target="_blank" rel="noopener noreferrer" href={`${buildWhatsAppLink(item.aluno.whatsapp)}?text=${encodeURIComponent(`Olá, ${item.aluno.nome.split(' ')[0]}! Passando para lembrar da mensalidade de ${item.competencia}, no valor de ${money(item.valor)}, com vencimento em ${dateBR(item.vencimento)}.\n\nChave PIX: ${PIX_KEY}`)}`}>Cobrar</a>}{filter !== 'entradas' && <button type="button" className={`${control} border-brand-blue bg-brand-blue text-white`} onClick={() => onRequestPayment(item)}>Dar baixa</button>}</div></li>)}</ul>}
    </div>
  </section>;
}
export function PaymentConfirmation({ item, busy, onClose, onConfirm, error }: { item: FinanceItem; busy: boolean; onClose: () => void; onConfirm: (date: string) => void; error?: string | null }) {
  const [date, setDate] = useState(today);
  return <div className="space-y-4"><p>{item.aluno.nome} · {money(item.valor)} · referência {item.competencia || 'não informada'}</p><label className="block text-sm">Data do recebimento<input type="date" value={date} max={today()} onChange={e => setDate(e.target.value)} className={`${control} mt-2 block w-full`} /></label>{error && <p role="alert" className="text-red-300">{error}</p>}<div className="flex flex-wrap gap-2"><button type="button" className={`${control} border-brand-blue bg-brand-blue text-white`} disabled={busy || !validPaymentDate(date, today())} onClick={() => onConfirm(date)}>{busy ? 'Salvando…' : 'Confirmar recebimento'}</button><button type="button" className={control} disabled={busy} onClick={onClose}>Cancelar</button></div></div>;
}
