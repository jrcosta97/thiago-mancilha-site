import { describe, expect, it } from 'vitest';
import type { AlunosRow, FaturasRow } from './supabase';
import { buildFinanceLedger, financialDate, validPaymentDate } from './finance-ledger';

const aluno = { id: 'ana', nome: 'Ana', status: 'ATIVO', permuta: false, mensalidade: 999 } as AlunosRow;
const invoice = (id: string, changes: Partial<FaturasRow> = {}): FaturasRow => ({
  id, aluno_id: aluno.id, mes_referencia: '11/2026', valor: 100, data_vencimento: '2026-11-06',
  data_pagamento: null, status: 'PENDING', observacao: null, registrado_em: null,
  registrado_por: null, created_at: '2026-11-01', updated_at: '2026-11-01', ...changes,
});
const month = '2026-11';
const today = '2026-11-12';

describe('financeiro por competência e data real de recebimento', () => {
  it('separa caixa de competência e usa o valor da fatura', () => {
    const ledger = buildFinanceLedger([aluno], [
      invoice('antiga', { mes_referencia: '10/2026', valor: 80, status: 'PAID', data_pagamento: '2026-11-05' }),
      invoice('antecipada', { valor: 90, status: 'PAID', data_pagamento: '2026-11-01T02:00:00Z' }),
      invoice('aberta', { valor: 110 }),
    ], month, today);
    expect(ledger.recebido).toBe(80);
    expect(ledger.previsto).toBe(200);
    expect(ledger.emAberto).toBe(110);
    expect(ledger.entradas.map(i => i.id)).toEqual(['antiga']);
    expect(ledger.receber.map(i => i.id)).toEqual(['aberta']);
  });

  it('reúne atrasos de qualquer competência do mais antigo ao recente, preservando o dia do vencimento', () => {
    const rows = [
      invoice('vence-hoje', { data_vencimento: today }),
      invoice('anterior', { mes_referencia: '09/2026', data_vencimento: '2026-09-10' }),
      invoice('atual'), invoice('cancelada', { status: 'CANCELLED' }),
    ];
    for (const selected of [month, '2026-09', '2026-12']) {
      const ledger = buildFinanceLedger([aluno], rows, selected, today);
      expect(ledger.atrasos.map(i => i.id)).toEqual(['anterior', 'atual']);
    }
  });

  it('preserva recebimentos anteriores de inativos e permutas sem cobrar permuta', () => {
    const alunos = [{ ...aluno, permuta: true }, { ...aluno, id: 'bia', status: 'INATIVO' as const }];
    const ledger = buildFinanceLedger(alunos, [
      invoice('permuta'), invoice('p1', { status: 'PAID', data_pagamento: '2026-11-03' }),
      invoice('p2', { aluno_id: 'bia', status: 'PAID', data_pagamento: '2026-11-04' }),
    ], month, today);
    expect(ledger.entradas.map(i => i.id)).toEqual(['p2', 'p1']);
    expect(ledger.recebido).toBe(200);
    expect(ledger.emAberto).toBe(0);
    expect(ledger.atrasos).toEqual([]);
  });

  it('não cria títulos virtuais nem inventa data para baixa legada', () => {
    expect(buildFinanceLedger([aluno], [], month, today).previsto).toBe(0);
    const ledger = buildFinanceLedger([aluno], [invoice('legado', { mes_referencia: null, status: 'PAID' })], month, today);
    expect(ledger.previsto).toBe(100);
    expect(ledger.entradas).toEqual([]);
    expect(ledger.receber).toEqual([]);
  });

  it('mantém o dia civil de datas sem horário e usa São Paulo para instantes', () => {
    expect(financialDate('2026-11-01')).toBe('2026-11-01');
    expect(financialDate('2026-11-01T02:00:00Z')).toBe('2026-10-31');
  });

  it('aceita somente datas reais até hoje para o recebimento', () => {
    expect(validPaymentDate('2024-02-29', today)).toBe(true);
    expect(validPaymentDate(today, today)).toBe(true);
    for (const invalid of ['2026-02-29', '2026-11-13', '2026-00-02', '']) {
      expect(validPaymentDate(invalid, today)).toBe(false);
    }
  });
});
