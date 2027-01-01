import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AlunosRow } from '@/lib/supabase';
import VisaoGeral from './VisaoGeral';

const base = {
  today: '2026-12-09', alunos: [], agendamentos: [], horarios: [],
  faturas: [], horariosIndisponiveis: false, paymentSaving: false,
  onMarcar: async () => {}, onRegistrarContato: async () => {},
  welcomeLink: () => '', onAbrirFinanceiro: () => {}, onAbrirAgenda: () => {},
  onAbrirLeads: () => {}, origemLabel: () => 'Ficha do site', onRequestPayment: () => {}, onOpenStudent: () => {},
};

const lead = (nome: string, created_at: string, overrides: Partial<AlunosRow> = {}): AlunosRow => ({
  id: nome, nome, created_at, updated_at: created_at, status: 'NOVO_LEAD',
  email: null, data_nascimento: null, idade: null, whatsapp: '', objetivo: null,
  goal_details: null, frequency: null, has_injury: false, injury_details: null, rotina: null,
  preferencia: null, origem: null, sheet_sync_at: null, whatsapp_link: null, mensalidade: null,
  permuta: false, dia_vencimento: null, ultimo_pagamento_data: null, primeiro_contato_em: null, ...overrides,
});

describe('Visão geral', () => {
  it('prioriza o primeiro contato mais antigo e exclui leads já contatados ou em negociação', () => {
    const data = '2026-12-09T16:00:00Z';
    const alunos = [
      lead('Recente', data), lead('Já contatado', data, { primeiro_contato_em: data }),
      lead('Em negociação', data, { status: 'EM_NEGOCIACAO' }), lead('Mais antigo', '2026-11-10T10:00:00Z'),
    ];
    const html = renderToStaticMarkup(<VisaoGeral {...base} alunos={alunos} />);
    expect(html).toContain('Mais antigo');
    expect(html).toContain('Recente');
    expect(html.indexOf('Mais antigo')).toBeLessThan(html.indexOf('Recente'));
    expect(html).not.toContain('Já contatado');
    expect(html).not.toContain('Em negociação');
  });

  it('exibe uma ocorrência fixa com permuta e a falta que já foi registrada', () => {
    const aluno = lead('Aluna permuta', '2026-11-01T10:00:00Z', {status: 'ATIVO', permuta: true});
    const timestamps = {created_at: aluno.created_at, updated_at: aluno.created_at};
    const html = renderToStaticMarkup(<VisaoGeral {...base} alunos={[aluno]}
      horarios={[{...timestamps, id: 'h', tenant_id: 't', aluno_id: aluno.id, dias_semana: [3], hora: '07:00:00',
        ativo: true, duracao_min: 60, inicio: '2026-11-01', fim: null, observacoes: null}]}
      agendamentos={[{...timestamps, id: 'a', aluno_id: aluno.id, data_hora: '2026-12-09T10:00:00Z',
        dia_semana: 3, status: 'FALTOU', observacoes: null, horario_fixo_id: 'h'}]} />);
    expect(html).toContain('07:00');
    expect(html).toContain('Permuta');
    expect(html).toContain('Faltou');
    expect(html.match(/<h3[^>]*>Aluna permuta<\/h3>/g)).toHaveLength(1);
  });

  it('prioriza pendências vencidas e de hoje e exclui permutas e valores quitados da fila', () => {
    const alunos = ['Aluno vencido', 'Aluno de hoje', 'Aluno permuta', 'Aluno quitado']
      .map((nome, i) => lead(nome, '2026-11-01T10:00:00Z', { status: 'ATIVO', permuta: i === 2 }));
    const faturas = alunos.map((aluno, i) => ({
      id: aluno.id, aluno_id: aluno.id, valor: 100, mes_referencia: '12/2026',
      status: i === 3 ? 'PAID' as const : 'PENDING' as const,
      data_vencimento: i === 0 ? '2026-12-08' : '2026-12-09',
      data_pagamento: i === 3 ? '2026-12-08' : null, observacao: null,
      registrado_em: null, registrado_por: null, created_at: aluno.created_at, updated_at: aluno.updated_at,
    }));
    const html = renderToStaticMarkup(<VisaoGeral {...base} alunos={alunos} faturas={faturas} />);
    expect(html.indexOf('Aluno vencido')).toBeLessThan(html.indexOf('Aluno de hoje'));
    expect(html).toContain('Vence hoje');
    expect(html).not.toContain('Aluno permuta');
    expect(html).not.toContain('Aluno quitado');
    expect(html).toMatch(/R\$\s200,00/u);
  });
});
