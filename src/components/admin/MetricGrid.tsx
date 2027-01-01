import type { LucideIcon } from 'lucide-react';

export interface MetricCardData {
  label: string;
  value: string;
  helper?: string;
  icon: LucideIcon;
  tone?: 'blue' | 'violet' | 'amber' | 'green';
}

export default function MetricGrid({ cards }: { cards: MetricCardData[] }) {
  // Um único tamanho por grupo, inclusive quando os valores monetários crescem.
  const longest = Math.max(9, ...cards.map(card => card.value.length));
  const fontSize = `clamp(1.25rem, ${198 / longest}cqi, 2.75rem)`;
  const columns = cards.length === 3 ? 'sm:grid-cols-3'
    : longest >= 12 ? 'min-[440px]:grid-cols-2 xl:grid-cols-4' : 'grid-cols-2 xl:grid-cols-4';
  return (
    <dl aria-label="Indicadores" className={`grid gap-3 ${columns}`}>
      {cards.map(({ label, value, helper, icon: Icon, tone = 'blue' }, index) => (
        <div key={label} data-tone={tone} className="admin-metric admin-enter min-w-0 border border-white/10 bg-brand-surface p-3 sm:p-5"
          style={{ animationDelay: `${index * 45}ms` }}>
          <dt className="flex items-center gap-2 text-sm uppercase leading-tight text-slate-200 sm:text-base">
            <Icon aria-hidden="true" size={18} className="shrink-0" />
            {label}
          </dt>
          <dd key={value} className="admin-value title-display mt-2 tabular-nums text-brand-ink"
            style={{ fontSize }}>
            {value}
          </dd>
          {helper && <dd className="mt-2 text-[0.8125rem] leading-snug text-brand-muted sm:text-sm">{helper}</dd>}
        </div>
      ))}
    </dl>
  );
}
