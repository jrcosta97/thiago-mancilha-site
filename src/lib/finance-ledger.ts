import type { AlunosRow, FaturasRow } from './supabase';
import { formatAgendaDateTime } from './agenda-dates';

export type FinanceFilter = 'receber' | 'entradas' | 'atrasos';
export interface FinanceItem {
  id: string;
  faturaId: string;
  aluno: AlunosRow;
  competencia: string;
  valor: number;
  vencimento: string | null;
  pagamento: string | null;
}
export function financialDate(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return formatAgendaDateTime(value).date;
}
export function validPaymentDate(value: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value > today) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function buildFinanceLedger(alunos: AlunosRow[], faturas: FaturasRow[], month: string, today: string) {
  const byId = new Map(alunos.map(aluno => [aluno.id, aluno]));
  const entries = faturas.flatMap(fatura => {
    const aluno = byId.get(fatura.aluno_id);
    if (!aluno) return [];
    const ref = fatura.mes_referencia;
    const competencia = ref && /^\d{2}\/\d{4}$/.test(ref) ? `${ref.slice(3)}-${ref.slice(0, 2)}` : ref && /^\d{4}-\d{2}$/.test(ref) ? ref : fatura.data_vencimento?.slice(0, 7) ?? '';
    const item: FinanceItem = { id: fatura.id, faturaId: fatura.id, aluno, competencia, valor: Number(fatura.valor), vencimento: fatura.data_vencimento, pagamento: fatura.data_pagamento ? financialDate(fatura.data_pagamento) : null };
    return [{ item, status: fatura.status }];
  });
  const open = entries.filter(({ item, status }) => (status === 'PENDING' || status === 'OVERDUE') && !item.aluno.permuta);
  const competence = entries.filter(({ item, status }) => item.competencia === month && status !== 'CANCELLED' && (!item.aluno.permuta || status === 'PAID'));
  const receber = open.filter(({ item }) => item.competencia === month).map(({ item }) => item).sort((a, b) => (a.vencimento ?? '').localeCompare(b.vencimento ?? ''));
  const atrasos = open.filter(({ item }) => item.vencimento && item.vencimento < today).map(({ item }) => item).sort((a, b) => (a.vencimento ?? '').localeCompare(b.vencimento ?? ''));
  const entradas = entries.filter(({ item, status }) => status === 'PAID' && item.pagamento?.startsWith(month)).map(({ item }) => item).sort((a, b) => (b.pagamento ?? '').localeCompare(a.pagamento ?? ''));
  const sum = (items: FinanceItem[]) => items.reduce((total, item) => total + item.valor, 0);
  return {
    receber,
    atrasos,
    entradas,
    pendentes: open.map(({ item }) => item),
    previsto: sum(competence.map(({ item }) => item)),
    emAberto: sum(receber),
    recebido: sum(entradas),
    recebidoDaCompetencia: sum(competence
      .filter(({ item, status }) => status === 'PAID' && item.pagamento)
      .map(({ item }) => item)),
  };
}
