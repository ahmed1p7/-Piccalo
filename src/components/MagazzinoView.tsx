/**
 * 📦 Magazzino — due magazzini (Bar / Cucina), allerte a due livelli, lista ordini.
 *
 * Schermata unica per la gestione delle scorte, pensata per essere usata
 * durante il servizio anche da telefono:
 *   • switch segmentato Bar | Cucina → due magazzini con prodotti SEPARATI
 *   • allerte a due livelli: "in esaurimento" (1°) ed "esaurito" (2°, da ordinare subito)
 *   • lista ordini raggruppata per fornitore, pronta da copiare su WhatsApp/email
 *   • viste: Articoli · Ordini · Movimenti · Inventario fisico
 *
 * Ordine di lettura dello schermo:
 *   1) intestazione + selettore magazzino
 *   2) banner di allerta
 *   3) riepilogo numerico
 *   4) ricerca + filtri
 *   5) elenco
 *   6) azione primaria (bottone fluttuante su mobile, header su desktop)
 *
 * Design system: esclusivamente token del tema "Charcoal Minimal"
 * (ink / mist / brand / semantici). Interfaccia interamente in italiano.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Boxes,
  Calendar,
  ChefHat,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Coffee,
  Copy,
  Download,
  Euro,
  History,
  Layers,
  Minus,
  Package,
  Pencil,
  Plus,
  Scale,
  Search,
  SlidersHorizontal,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEPOT_LABEL,
  DEPOT_SHORT,
  Depot,
  InventoryItem,
  InventoryLog,
  ItemCategory,
  ItemType,
  StockStatus,
} from '../types';
import {
  buildOrderList,
  criticalLevelOf,
  defaultDepot,
  getStockStatus,
  splitByDepot,
  summarizeStock,
} from '../utils/stock';
import type { OrderGroup, OrderLine } from '../utils/stock';
import { CATALOGO_GENERATO } from '../data/catalogo.generated';
import {
  Amount,
  Badge,
  Btn,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  SectionTitle,
  Select,
  Stat,
  Textarea,
  euro,
} from './ui';

/* ═══════════════════════════════════════════════════════════════════
   Tipi e costanti di sezione
   ═══════════════════════════════════════════════════════════════════ */

type View = 'articoli' | 'ordini' | 'movimenti' | 'inventario';
type TypeFilter = 'tutti' | ItemType;
type AlertFilter = 'tutti' | 'in_esaurimento' | 'esauriti';
type ChangeFilter = 'tutti' | InventoryLog['changeType'];

/** I due magazzini, nell'ordine in cui vengono mostrati. */
const DEPOTS: Depot[] = ['bar', 'cucina'];

const CATEGORIES: { value: ItemCategory; label: string; short: string }[] = [
  { value: 'cibo', label: 'Alimentare / Cibo', short: 'Cibo' },
  { value: 'bevande', label: 'Bevande & Vini', short: 'Bevande' },
  { value: 'pulizia', label: 'Pulizia & Igiene', short: 'Pulizia' },
  { value: 'packaging', label: 'Packaging & Asporto', short: 'Packaging' },
  { value: 'altro', label: 'Altro', short: 'Altro' },
];

const CATEGORY_LABEL: Record<ItemCategory, string> = {
  cibo: 'Alimentare / Cibo',
  bevande: 'Bevande & Vini',
  pulizia: 'Pulizia & Igiene',
  packaging: 'Packaging & Asporto',
  altro: 'Altro',
};

const UNITS: { value: string; label: string }[] = [
  { value: 'kg', label: 'kg (Chilogrammi)' },
  { value: 'lt', label: 'lt (Litri)' },
  { value: 'pz', label: 'pz (Pezzi / Porzioni)' },
  { value: 'bt', label: 'bt (Bottiglie)' },
  { value: 'conf', label: 'conf (Confezioni)' },
];

const CHANGE_TYPES: { value: ChangeFilter; label: string }[] = [
  { value: 'tutti', label: 'Tutti' },
  { value: 'carico', label: 'Carichi' },
  { value: 'scarico', label: 'Scarichi' },
  { value: 'rettifica', label: 'Rettifiche' },
  { value: 'vendita', label: 'Vendite' },
];

/** Icona associata a ogni magazzino. */
const DEPOT_ICON: Record<Depot, React.ElementType> = {
  bar: Coffee,
  cucina: ChefHat,
};

/** Icona dello stato scorta (1° livello = warning, 2° livello = allarme). */
const STATUS_ICON: Record<StockStatus, React.ElementType> = {
  ok: CheckCircle2,
  quasi_finito: AlertTriangle,
  esaurito: AlertOctagon,
};

/* ═══════════════════════════════════════════════════════════════════
   Helper di formattazione
   ═══════════════════════════════════════════════════════════════════ */

/** Quantità compatta (niente zeri inutili, separatore decimale italiano). */
const formatQty = (value: number | undefined): string => {
  const n = Number(value) || 0;
  return new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 }).format(n);
};

/** Data/ora in formato italiano, con fallback sul valore grezzo. */
const formatDateTime = (value: string): string => {
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleString('it-IT', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
};

/** Data breve in formato italiano (per le scadenze). */
const formatDate = (value?: string): string => {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

/** Data odierna in formato italiano (intestazione della lista ordini). */
const today = (): string =>
  new Date().toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** Concordanza di numero in italiano (1 prodotto / 2 prodotti). */
const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/* ═══════════════════════════════════════════════════════════════════
   Copia negli appunti (Clipboard API + fallback)
   ═══════════════════════════════════════════════════════════════════ */

/** Copia un testo negli appunti, con fallback per contesti non sicuri. */
const copyToClipboard = async (text: string): Promise<boolean> => {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* si prosegue con il fallback */
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
};

/* ═══════════════════════════════════════════════════════════════════
   Badge e chip riutilizzabili
   ═══════════════════════════════════════════════════════════════════ */

/** Badge del tipo di movimento (carico / scarico / rettifica / vendita). */
const ChangeBadge: React.FC<{ type: InventoryLog['changeType'] }> = ({ type }) => {
  const map: Record<InventoryLog['changeType'], { label: string; className: string }> = {
    carico: { label: 'Carico', className: 'bg-mint-600/15 text-mint-400 border-mint-400/25' },
    scarico: { label: 'Scarico', className: 'bg-rose-600/15 text-rose-400 border-rose-400/25' },
    rettifica: { label: 'Rettifica', className: 'bg-violet-400/15 text-violet-400 border-violet-400/25' },
    vendita: { label: 'Vendita', className: 'bg-ink-700/60 text-mist-300 border-ink-600' },
  };
  const meta = map[type] ?? map.rettifica;
  return <span className={`badge border ${meta.className}`}>{meta.label}</span>;
};

/** Badge dello stato scorta con icona: 1° livello (amber) / 2° livello (rose). */
const StatusBadge: React.FC<{ status: StockStatus; label: string }> = ({ status, label }) => {
  const Icon = STATUS_ICON[status];
  const tone = status === 'esaurito' ? 'rose' : status === 'quasi_finito' ? 'amber' : 'mint';
  const urgent = status === 'esaurito';
  return (
    <Badge
      tone={tone}
      className={urgent ? 'shadow-[0_0_14px_-3px_rgb(251_113_133/0.7)]' : ''}
    >
      <Icon className="w-3 h-3" />
      {label}
    </Badge>
  );
};

/** Chip filtrante compatto (usato per categorie e tipologie). */
const FilterChip: React.FC<{
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ active, onClick, children }) => (
  <button
    type="button"
    onClick={onClick}
    className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide transition-colors ${
      active
        ? 'bg-brand-500/15 text-brand-300 border-brand-500/35'
        : 'bg-ink-900 text-mist-400 border-ink-700 hover:text-mist-100 hover:border-ink-600'
    }`}
  >
    {children}
  </button>
);

/** Etichetta di sezione dentro i moduli. */
const FormSection: React.FC<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <div>
    <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-mist-500">{title}</p>
    {children}
  </div>
);

/* ═══════════════════════════════════════════════════════════════════
   🏪 Selettore di magazzino
   ═══════════════════════════════════════════════════════════════════ */

const DepotSwitch: React.FC<{
  value: Depot;
  onChange: (depot: Depot) => void;
  counts: Record<Depot, { total: number; alerts: number }>;
}> = ({ value, onChange, counts }) => (
  <div
    className="surface flex max-w-xl items-stretch gap-1 p-1"
    role="tablist"
    aria-label="Magazzino"
  >
    {DEPOTS.map((d) => {
      const active = value === d;
      const Icon = DEPOT_ICON[d];
      const stat = counts[d];
      return (
        <button
          key={d}
          type="button"
          role="tab"
          aria-selected={active}
          onClick={() => onChange(d)}
          className={`min-w-0 flex-1 rounded-xl border px-2 py-2 transition-colors sm:px-4 sm:py-2.5 ${
            active
              ? 'border-brand-500/30 bg-brand-500/15 text-brand-300'
              : 'border-transparent text-mist-400 hover:bg-ink-800 hover:text-mist-100'
          }`}
        >
          <span className="flex items-center justify-center gap-2">
            <Icon className="w-4 h-4 shrink-0" />
            <span className="truncate text-sm font-bold">{DEPOT_SHORT[d]}</span>
          </span>
          <span className="mt-1 flex items-center justify-center gap-1.5 text-[11px]">
            <span className="tnum text-mist-500">{stat.total} articoli</span>
            {stat.alerts > 0 && (
              <span className="tnum inline-flex items-center gap-1 rounded-full border border-rose-400/30 bg-rose-600/15 px-1.5 py-0.5 text-[10px] font-bold text-rose-400">
                <AlertOctagon className="w-2.5 h-2.5" />
                {stat.alerts}
              </span>
            )}
          </span>
        </button>
      );
    })}
  </div>
);

/* ═══════════════════════════════════════════════════════════════════
   🚨 Banner di allerta
   ═══════════════════════════════════════════════════════════════════ */

const AlertBanner: React.FC<{
  tone: 'rose' | 'amber';
  icon: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}> = ({ tone, icon, title, description, action }) => {
  const rose = tone === 'rose';
  return (
    <div
      className={`flex items-start gap-3 rounded-2xl border px-3.5 py-3 ${
        rose ? 'border-rose-400/35 bg-rose-600/15' : 'border-amber-400/30 bg-amber-600/15'
      }`}
    >
      <span
        className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border bg-ink-900/70 ${
          rose ? 'border-rose-400/40 text-rose-400' : 'border-amber-400/40 text-amber-400'
        }`}
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-sm font-bold leading-snug ${rose ? 'text-rose-400' : 'text-amber-400'}`}>
          {title}
        </p>
        {description && (
          <p className="mt-0.5 text-[11px] leading-relaxed text-mist-400">{description}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
};

/* ═══════════════════════════════════════════════════════════════════
   📦 Riga articolo
   ═══════════════════════════════════════════════════════════════════ */

const ItemRow: React.FC<{
  item: InventoryItem;
  onQuickAdjust: (item: InventoryItem, delta: number) => void;
  onManualAdjust: (item: InventoryItem) => void;
  onEdit: (item: InventoryItem) => void;
  onDelete: (item: InventoryItem) => void;
}> = ({ item, onQuickAdjust, onManualAdjust, onEdit, onDelete }) => {
  const status = getStockStatus(item);
  const critical = criticalLevelOf(item);

  const borderTone =
    status.tone === 'rose'
      ? 'border-l-rose-400'
      : status.tone === 'amber'
      ? 'border-l-amber-400'
      : 'border-l-ink-700';
  const barTone =
    status.tone === 'rose'
      ? 'bg-rose-400'
      : status.tone === 'amber'
      ? 'bg-amber-400'
      : 'bg-mint-400';
  const qtyColor =
    status.tone === 'rose'
      ? 'text-rose-400'
      : status.tone === 'amber'
      ? 'text-amber-400'
      : 'text-mist-100';

  // La barra mostra la giacenza rispetto al "pieno" di riferimento (2× soglie).
  const reference = Math.max(item.minThreshold * 2, critical * 2, item.currentQuantity, 1);
  const levelPct = Math.min(100, Math.max(0, (item.currentQuantity / reference) * 100));

  return (
    <div
      className={`flex flex-col gap-3 border-l-4 py-3 pl-3 pr-1 sm:flex-row sm:items-center sm:gap-4 sm:pr-2 ${
        status.tone === 'rose' ? 'bg-rose-600/[0.06]' : ''
      } ${borderTone}`}
    >
      {/* Nome, stato e metadati */}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="min-w-0 max-w-full truncate text-sm font-bold text-mist-100">
            {item.name}
          </h3>
          <StatusBadge status={status.status} label={status.label} />
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-mist-500">
          <span className="inline-flex items-center gap-1">
            <Tag className="w-3 h-3" />
            {CATEGORY_LABEL[item.category]}
          </span>
          {item.supplier && (
            <span className="inline-flex max-w-[12rem] items-center gap-1 truncate">
              <Scale className="w-3 h-3" />
              {item.supplier}
            </span>
          )}
          {item.expirationDate && (
            <span className="inline-flex items-center gap-1">
              <Calendar className="w-3 h-3" />
              Scad. {formatDate(item.expirationDate)}
            </span>
          )}
          {item.costPrice ? (
            <span className="inline-flex items-center gap-1 sm:hidden">
              <Euro className="w-3 h-3" />
              {formatQty(item.costPrice)} €/unità
            </span>
          ) : null}
        </div>

        {item.notes && (
          <p className="mt-1 line-clamp-1 text-[11px] leading-relaxed text-mist-500">
            {item.notes}
          </p>
        )}

        {/* Livello di giacenza rispetto alle soglie */}
        <div className="mt-2 h-1 w-full max-w-[220px] overflow-hidden rounded-full bg-ink-700">
          <div className={`h-full rounded-full ${barTone}`} style={{ width: `${levelPct}%` }} />
        </div>
      </div>

      {/* Giacenza e soglie */}
      <div className="flex items-end justify-between gap-2 sm:shrink-0 sm:justify-end sm:gap-4">
        <div className="text-left sm:text-right">
          <div className="section-title">Giacenza</div>
          <div className="mt-0.5 flex items-baseline gap-1">
            <span className={`tnum text-lg font-bold ${qtyColor}`}>
              {formatQty(item.currentQuantity)}
            </span>
            <span className="text-[11px] text-mist-500">{item.unit}</span>
          </div>
        </div>

        <div className="text-left sm:text-right">
          <div className="section-title">Soglia min</div>
          <div className="mt-0.5 text-sm font-bold tnum text-mist-300">
            {formatQty(item.minThreshold)}
            <span className="text-[11px] font-normal text-mist-500"> {item.unit}</span>
          </div>
        </div>

        <div className="text-left sm:text-right">
          <div className="section-title">Critico</div>
          <div className="mt-0.5 text-sm font-bold tnum text-mist-300">
            {formatQty(critical)}
            <span className="text-[11px] font-normal text-mist-500"> {item.unit}</span>
          </div>
        </div>

        <div className="hidden text-left lg:block lg:text-right">
          <div className="section-title">Costo</div>
          <div className="mt-0.5">
            {item.costPrice ? (
              <Amount value={item.costPrice} size="sm" />
            ) : (
              <span className="text-xs text-mist-500">—</span>
            )}
          </div>
        </div>
      </div>

      {/* Azioni rapide */}
      <div className="flex shrink-0 items-center gap-1.5">
        <Btn
          variant="soft"
          size="sm"
          title={`Scarica 1 ${item.unit}`}
          onClick={() => onQuickAdjust(item, -1)}
          className="!px-2.5 hover:!text-rose-400"
        >
          <Minus className="w-3.5 h-3.5" />
          1
        </Btn>
        <Btn
          variant="soft"
          size="sm"
          title={`Carica 1 ${item.unit}`}
          onClick={() => onQuickAdjust(item, 1)}
          className="!px-2.5"
        >
          1
          <Plus className="w-3.5 h-3.5" />
        </Btn>
        <Btn
          variant="ghost"
          size="sm"
          title="Rettifica quantità manualmente"
          onClick={() => onManualAdjust(item)}
          className="!px-2"
        >
          <SlidersHorizontal className="w-4 h-4" />
        </Btn>
        <Btn
          variant="ghost"
          size="sm"
          title="Modifica articolo"
          onClick={() => onEdit(item)}
          className="!px-2"
        >
          <Pencil className="w-4 h-4" />
        </Btn>
        <Btn
          variant="ghost"
          size="sm"
          title="Elimina articolo"
          onClick={() => onDelete(item)}
          className="!px-2 hover:!text-rose-400"
        >
          <Trash2 className="w-4 h-4" />
        </Btn>
      </div>
    </div>
  );
};

/* ═══════════════════════════════════════════════════════════════════
   📋 Lista ordini al fornitore
   ═══════════════════════════════════════════════════════════════════ */

/** Testo pronto da incollare su WhatsApp / email. */
const buildOrderText = (
  groups: OrderGroup[],
  depot: Depot,
  quantityOf: (line: OrderLine) => number,
  totals: { lines: number; units: number; cost: number }
): string => {
  const out: string[] = [];
  out.push(`LISTA ORDINI — ${DEPOT_LABEL[depot]}`);
  out.push(
    `Data: ${today()} · ${totals.lines} ${plural(totals.lines, 'prodotto', 'prodotti')} · ${formatQty(
      totals.units
    )} ${plural(totals.units, 'pezzo', 'pezzi')} · ${euro(totals.cost)} €`
  );
  out.push('Formato: giacenza/da ordinare · quantità in unità di misura');
  out.push('');

  for (const group of groups) {
    out.push(`FORNITORE: ${group.supplier}`);
    for (const line of group.lines) {
      const qty = quantityOf(line);
      out.push(
        `• ${line.item.name} ${formatQty(line.item.currentQuantity)}/${formatQty(qty)} — da ordinare ${formatQty(
          qty
        )} ${line.item.unit}`
      );
    }
    out.push('');
  }

  out.push(
    `TOTALE: ${totals.lines} ${plural(totals.lines, 'prodotto', 'prodotti')} · ${formatQty(
      totals.units
    )} ${plural(totals.units, 'pezzo', 'pezzi')} · ${euro(totals.cost)} €`
  );
  return out.join('\n');
};

const OrderListView: React.FC<{
  groups: OrderGroup[];
  depot: Depot;
  quantities: Record<string, number>;
  onChangeQuantity: (itemId: string, value: number) => void;
  onCopy: () => void;
  copied: boolean;
  totals: { lines: number; units: number; cost: number };
}> = ({ groups, depot, quantities, onChangeQuantity, onCopy, copied, totals }) => {
  const quantityOf = (line: OrderLine) => quantities[line.item.id] ?? line.suggested;

  if (groups.length === 0) {
    return (
      <Card className="p-3 sm:p-4">
        <SectionTitle>Lista Ordini al Fornitore</SectionTitle>
        <EmptyState
          icon={<ClipboardList className="w-6 h-6" />}
          title="Nessun prodotto da ordinare."
          description={`Nel ${DEPOT_LABEL[depot]} non ci sono prodotti sotto soglia: la scorta è completa.`}
        />
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {/* Intestazione lista ordini */}
      <Card className="p-3 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-mist-100">Lista Ordini al Fornitore</h2>
            <p className="mt-1 text-xs text-mist-500">
              {DEPOT_LABEL[depot]} · {totals.lines}{' '}
              {plural(totals.lines, 'prodotto', 'prodotti')} da riordinare, raggruppati per
              fornitore.
            </p>
          </div>
          <Btn
            variant="primary"
            size="sm"
            onClick={onCopy}
            className="w-full shrink-0 whitespace-nowrap sm:w-auto"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Lista copiata' : 'Copia lista ordini'}
          </Btn>
        </div>

        {/* Totali */}
        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="surface-raised px-3 py-2">
            <div className="section-title">Prodotti</div>
            <div className="tnum mt-0.5 text-lg font-bold text-mist-100">{totals.lines}</div>
          </div>
          <div className="surface-raised px-3 py-2">
            <div className="section-title">Pezzi</div>
            <div className="tnum mt-0.5 text-lg font-bold text-mist-100">
              {formatQty(totals.units)}
            </div>
          </div>
          <div className="surface-raised px-3 py-2">
            <div className="section-title">Costo stimato</div>
            <div className="mt-0.5">
              <Amount value={totals.cost} size="lg" className="!text-base sm:!text-lg" />
            </div>
          </div>
        </div>
      </Card>

      {/* Gruppi per fornitore */}
      {groups.map((group) => {
        const groupUnits = group.lines.reduce((s, l) => s + quantityOf(l), 0);
        const groupCost = group.lines.reduce(
          (s, l) => s + quantityOf(l) * (Number(l.item.costPrice) || 0),
          0
        );

        return (
          <Card key={group.supplier} className="p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Scale className="w-4 h-4 shrink-0 text-brand-300" />
                <h3 className="truncate text-sm font-bold text-mist-100">{group.supplier}</h3>
                <Badge tone="neutral">
                  {group.lines.length}{' '}
                  {plural(group.lines.length, 'prodotto', 'prodotti')}
                </Badge>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-mist-500">
                <span className="tnum">
                  {formatQty(groupUnits)} {plural(groupUnits, 'pezzo', 'pezzi')}
                </span>
                <Amount value={groupCost} size="sm" />
              </div>
            </div>

            <div className="mt-2 divide-y divide-ink-700">
              {group.lines.map((line) => {
                const qty = quantityOf(line);
                const item = line.item;
                return (
                  <div
                    key={item.id}
                    className={`flex items-center gap-3 py-2.5 ${
                      line.status.tone === 'rose' ? 'border-l-2 border-l-rose-400 pl-2' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="min-w-0 max-w-full truncate text-sm font-bold text-mist-100">
                          {item.name}
                        </span>
                        <StatusBadge status={line.status.status} label={line.status.label} />
                      </div>
                      <div className="mt-0.5 text-[11px] text-mist-500">
                        Giacenza{' '}
                        <span className="tnum font-bold text-mist-300">
                          {formatQty(item.currentQuantity)} {item.unit}
                        </span>
                        {' · da ordinare '}
                        <span className="tnum font-bold text-brand-300">
                          {formatQty(qty)} {item.unit}
                        </span>
                      </div>
                    </div>

                    {/* Correzione della quantità da ordinare */}
                    <div className="flex shrink-0 items-center gap-1">
                      <Btn
                        variant="soft"
                        size="sm"
                        title="Diminuisci la quantità da ordinare"
                        onClick={() => onChangeQuantity(item.id, Math.max(0, qty - 1))}
                        className="!px-2"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </Btn>
                      <span className="tnum min-w-[3.5rem] text-center text-sm font-bold text-mist-100">
                        {formatQty(qty)}
                        <span className="ml-1 text-[10px] font-normal text-mist-500">
                          {item.unit}
                        </span>
                      </span>
                      <Btn
                        variant="soft"
                        size="sm"
                        title="Aumenta la quantità da ordinare"
                        onClick={() => onChangeQuantity(item.id, qty + 1)}
                        className="!px-2"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </Btn>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        );
      })}

      {/* Totale generale */}
      <Card className="flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4">
        <div className="flex items-center gap-2">
          <ClipboardList className="w-4 h-4 text-brand-300" />
          <span className="text-sm font-bold text-mist-100">Totale lista ordini</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="tnum text-xs text-mist-400">
            {totals.lines} {plural(totals.lines, 'prodotto', 'prodotti')} · {formatQty(totals.units)}{' '}
            {plural(totals.units, 'pezzo', 'pezzi')}
          </span>
          <Amount value={totals.cost} size="lg" tone="mint" />
        </div>
      </Card>

      {/* Copia lista (azione secondaria, comoda su mobile) */}
      <Btn variant="soft" full onClick={onCopy} className="md:hidden">
        {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
        {copied ? 'Lista copiata negli appunti' : 'Copia lista ordini'}
      </Btn>
    </div>
  );
};

/* ═══════════════════════════════════════════════════════════════════
   🧭 Magazzino
   ═══════════════════════════════════════════════════════════════════ */

export const MagazzinoView: React.FC = () => {
  const {
    inventory,
    inventoryLogs,
    addInventoryItem,
    updateInventoryItem,
    deleteInventoryItem,
    adjustQuantity,
    performPhysicalInventoryCount,
    importCatalog,
    currentUser,
  } = useApp();

  // ── Magazzino selezionato ──
  const [depot, setDepot] = useState<Depot>('bar');
  // ℹ️ messaggio temporaneo (import catalogo, ecc.)
  const [importMsg, setImportMsg] = useState<string>('');

  // ── Vista attiva ──
  const [view, setView] = useState<View>('articoli');

  // ── Filtri ──
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('tutti');
  const [selectedCategory, setSelectedCategory] = useState<ItemCategory | 'tutti'>('tutti');
  const [alertFilter, setAlertFilter] = useState<AlertFilter>('tutti');

  // ── Movimenti ──
  const [changeFilter, setChangeFilter] = useState<ChangeFilter>('tutti');
  const [logLimit, setLogLimit] = useState(50);

  // ── Modali ──
  const [isAddEditModalOpen, setIsAddEditModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [quickAdjustModalItem, setQuickAdjustModalItem] = useState<InventoryItem | null>(null);
  const [adjustDelta, setAdjustDelta] = useState<number>(0);
  const [adjustReason, setAdjustReason] = useState<string>('Carico da fornitore');

  // ── Inventario fisico ──
  const [physicalCounts, setPhysicalCounts] = useState<Record<string, number>>({});
  const [physicalNotes, setPhysicalNotes] = useState<string>('Controllo settimanale di magazzino');
  const [inventorySaved, setInventorySaved] = useState(false);

  // ── Lista ordini ──
  const [orderQuantities, setOrderQuantities] = useState<Record<string, number>>({});
  const [copied, setCopied] = useState(false);

  // ── Notifica temporanea ──
  const [toast, setToast] = useState<{ text: string; tone: 'mint' | 'rose' } | null>(null);

  // ── Modulo di aggiunta / modifica ──
  const [formData, setFormData] = useState({
    name: '',
    type: 'materiale' as ItemType,
    category: 'cibo' as ItemCategory,
    depot: 'bar' as Depot,
    currentQuantity: 10,
    minThreshold: 5,
    criticalThreshold: '' as number | '',
    orderQuantity: '' as number | '',
    unit: 'kg',
    supplier: '',
    expirationDate: '',
    notes: '',
    costPrice: 0,
    sellPrice: 0,
  });

  /* ───────────────────────────────────────────────────────────────
     Notifica temporanea (auto-dismiss)
     ─────────────────────────────────────────────────────────────── */

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(timer);
  }, [toast]);

  /* ───────────────────────────────────────────────────────────────
     Dati derivati
     ─────────────────────────────────────────────────────────────── */

  /** Articoli divisi per magazzino (con migrazione automatica dei dati vecchi). */
  const itemsByDepot = useMemo(() => splitByDepot(inventory), [inventory]);

  /** Articoli del magazzino selezionato. */
  const depotItems = useMemo(() => itemsByDepot[depot], [itemsByDepot, depot]);

  /** Numeri per il selettore di magazzino (articoli e allerte per magazzino). */
  const depotCounts = useMemo(() => {
    const out = {} as Record<Depot, { total: number; alerts: number }>;
    for (const d of DEPOTS) {
      const items = itemsByDepot[d];
      const s = summarizeStock(items);
      out[d] = { total: s.total, alerts: s.low + s.out };
    }
    return out;
  }, [itemsByDepot]);

  /** Riepilogo numerico del magazzino selezionato. */
  const summary = useMemo(() => summarizeStock(depotItems), [depotItems]);

  /** Prodotti esauriti (2° livello) del magazzino selezionato. */
  const outOfStockItems = useMemo(
    () => depotItems.filter((i) => getStockStatus(i).status === 'esaurito'),
    [depotItems]
  );

  /** Prodotti in esaurimento (1° livello) del magazzino selezionato. */
  const lowStockItems = useMemo(
    () => depotItems.filter((i) => getStockStatus(i).status === 'quasi_finito'),
    [depotItems]
  );

  /** Articoli filtrati per ricerca, tipologia, categoria e allerta. */
  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return depotItems
      .filter((item) => {
        if (typeFilter !== 'tutti' && item.type !== typeFilter) return false;

        if (
          q &&
          !item.name.toLowerCase().includes(q) &&
          !item.supplier.toLowerCase().includes(q)
        ) {
          return false;
        }

        if (selectedCategory !== 'tutti' && item.category !== selectedCategory) return false;

        const status = getStockStatus(item).status;
        if (alertFilter === 'in_esaurimento' && status !== 'quasi_finito') return false;
        if (alertFilter === 'esauriti' && status !== 'esaurito') return false;

        return true;
      })
      // Le allerte in cima: prima gli esauriti, poi i prodotti in esaurimento.
      .sort((a, b) => {
        const ua = getStockStatus(a).urgency;
        const ub = getStockStatus(b).urgency;
        if (ua !== ub) return ua - ub;
        return a.name.localeCompare(b.name, 'it');
      });
  }, [depotItems, typeFilter, searchTerm, selectedCategory, alertFilter]);

  /** Movimenti filtrati per tipologia. */
  const filteredLogs = useMemo(() => {
    const list = [...inventoryLogs].sort((a, b) =>
      String(b.timestamp).localeCompare(String(a.timestamp))
    );
    return changeFilter === 'tutti' ? list : list.filter((log) => log.changeType === changeFilter);
  }, [inventoryLogs, changeFilter]);

  /** Differenze rilevate durante l'inventario fisico (solo magazzino selezionato). */
  const physicalDiffCount = useMemo(
    () =>
      depotItems.filter((item) => {
        const counted = physicalCounts[item.id];
        return counted !== undefined && counted !== item.currentQuantity;
      }).length,
    [physicalCounts, depotItems]
  );

  /** Gruppi di riordino del magazzino selezionato. */
  const orderGroups = useMemo(() => buildOrderList(depotItems), [depotItems]);

  /** Totali della lista ordini (quantità eventualmente corrette a mano). */
  const orderTotals = useMemo(() => {
    let lines = 0;
    let units = 0;
    let cost = 0;
    for (const group of orderGroups) {
      for (const line of group.lines) {
        const qty = orderQuantities[line.item.id] ?? line.suggested;
        lines += 1;
        units += qty;
        cost += qty * (Number(line.item.costPrice) || 0);
      }
    }
    return { lines, units, cost };
  }, [orderGroups, orderQuantities]);

  /* ───────────────────────────────────────────────────────────────
     Handler
     ─────────────────────────────────────────────────────────────── */

  /**
   * 📥 Importa il catalogo prodotti generato dal PDF del ristorante.
   *    Gli articoli già presenti non vengono toccati.
   */
  const handleImportCatalog = () => {
    const added = importCatalog(CATALOGO_GENERATO);
    const bar = CATALOGO_GENERATO.filter((c) => c.depot === 'bar').length;
    const cucina = CATALOGO_GENERATO.length - bar;
    setImportMsg(
      added > 0
        ? `✅ ${added} prodotti importati (${bar} bar · ${cucina} cucina). ` +
          `Le quantità sono quelle d'ordine abituale: usa "Inventario fisico" per allinearle alla scorta reale.`
        : 'Tutti i prodotti del catalogo sono già presenti.'
    );
    setTimeout(() => setImportMsg(''), 8000);
  };

  /** Apre il modulo per un nuovo articolo (magazzino = tab selezionato). */
  const handleOpenAddModal = () => {
    setEditingItem(null);
    setFormData({
      name: '',
      type: typeFilter === 'prodotto' ? 'prodotto' : 'materiale',
      category: selectedCategory === 'tutti' ? 'cibo' : selectedCategory,
      depot,
      currentQuantity: 10,
      minThreshold: 5,
      criticalThreshold: '',
      orderQuantity: '',
      unit: 'kg',
      supplier: '',
      expirationDate: '',
      notes: '',
      costPrice: 0,
      sellPrice: 0,
    });
    setIsAddEditModalOpen(true);
  };

  /** Apre il modulo per modificare un articolo esistente. */
  const handleOpenEditModal = (item: InventoryItem) => {
    setEditingItem(item);
    setFormData({
      name: item.name,
      type: item.type,
      category: item.category,
      depot: defaultDepot(item),
      currentQuantity: item.currentQuantity,
      minThreshold: item.minThreshold,
      criticalThreshold: item.criticalThreshold ?? '',
      orderQuantity: item.orderQuantity ?? '',
      unit: item.unit,
      supplier: item.supplier,
      expirationDate: item.expirationDate || '',
      notes: item.notes || '',
      costPrice: item.costPrice || 0,
      sellPrice: item.sellPrice || 0,
    });
    setIsAddEditModalOpen(true);
  };

  /** Salva il modulo (nuovo articolo o modifica). */
  const handleSaveAddEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) return;

    const critical =
      formData.criticalThreshold === '' ? undefined : Number(formData.criticalThreshold);
    const orderQty = formData.orderQuantity === '' ? undefined : Number(formData.orderQuantity);

    const payload = {
      name: formData.name.trim(),
      type: formData.type,
      category: formData.category,
      depot: formData.depot,
      currentQuantity: Number(formData.currentQuantity),
      minThreshold: Number(formData.minThreshold),
      unit: formData.unit,
      supplier: formData.supplier,
      expirationDate: formData.expirationDate || undefined,
      notes: formData.notes,
      costPrice: Number(formData.costPrice),
      sellPrice: formData.type === 'prodotto' ? Number(formData.sellPrice) : undefined,
      ...(critical !== undefined ? { criticalThreshold: critical } : {}),
      ...(orderQty !== undefined ? { orderQuantity: orderQty } : {}),
    };

    if (editingItem) {
      updateInventoryItem(editingItem.id, payload);
    } else {
      addInventoryItem(payload);
    }
    setIsAddEditModalOpen(false);
  };

  /** Correzione rapida in linea: +/- 1 unità, con causale automatica. */
  const applyQuickAdjust = (item: InventoryItem, delta: number) => {
    adjustQuantity(
      item.id,
      delta,
      delta > 0 ? 'Carico rapido durante il servizio' : 'Consumo rapido durante il servizio'
    );
  };

  /** Rettifica manuale: delta e causale libere. */
  const handleOpenManualAdjust = (item: InventoryItem) => {
    setQuickAdjustModalItem(item);
    setAdjustDelta(0);
    setAdjustReason('Carico da fornitore');
  };

  const handleConfirmQuickAdjust = () => {
    if (quickAdjustModalItem && adjustDelta !== 0) {
      adjustQuantity(quickAdjustModalItem.id, adjustDelta, adjustReason.trim() || 'Movimento manuale');
      setQuickAdjustModalItem(null);
    }
  };

  const handleDeleteItem = (item: InventoryItem) => {
    if (confirm(`Sei sicuro di voler eliminare "${item.name}"?`)) {
      deleteInventoryItem(item.id);
    }
  };

  /** Salva le rettifiche dell'inventario fisico (solo il magazzino selezionato). */
  const handleApplyPhysicalInventory = () => {
    const ids = new Set(depotItems.map((i) => i.id));
    const counts = Object.fromEntries(
      Object.entries(physicalCounts).filter(([id]) => ids.has(id))
    );
    performPhysicalInventoryCount(counts, physicalNotes);
    setInventorySaved(true);
    setPhysicalCounts({});
    setView('articoli');
  };

  /** Cambia la quantità da ordinare di una riga della lista ordini. */
  const handleChangeOrderQuantity = (itemId: string, value: number) => {
    setOrderQuantities((prev) => ({ ...prev, [itemId]: Math.max(0, value) }));
  };

  /** Copia la lista ordini negli appunti. */
  const handleCopyOrderList = async () => {
    const text = buildOrderText(
      orderGroups,
      depot,
      (line) => orderQuantities[line.item.id] ?? line.suggested,
      orderTotals
    );
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopied(true);
      setToast({ text: 'Lista ordini copiata negli appunti', tone: 'mint' });
      setTimeout(() => setCopied(false), 2800);
    } else {
      setToast({ text: 'Copia non riuscita: copia il testo a mano', tone: 'rose' });
    }
  };

  const resetFilters = () => {
    setSearchTerm('');
    setTypeFilter('tutti');
    setSelectedCategory('tutti');
    setAlertFilter('tutti');
  };

  /* ───────────────────────────────────────────────────────────────
     Rendering
     ─────────────────────────────────────────────────────────────── */

  const hasActiveFilters =
    searchTerm.trim() !== '' ||
    typeFilter !== 'tutti' ||
    selectedCategory !== 'tutti' ||
    alertFilter !== 'tutti';

  /** Stato scorta previsto dai dati del modulo (anteprima live). */
  const previewStatus = getStockStatus({
    id: editingItem?.id ?? 'anteprima',
    name: formData.name || 'Nuovo articolo',
    type: formData.type,
    category: formData.category,
    depot: formData.depot,
    currentQuantity: Number(formData.currentQuantity) || 0,
    minThreshold: Number(formData.minThreshold) || 0,
    criticalThreshold:
      formData.criticalThreshold === '' ? undefined : Number(formData.criticalThreshold),
    orderQuantity: formData.orderQuantity === '' ? undefined : Number(formData.orderQuantity),
    unit: formData.unit,
    supplier: formData.supplier,
    costPrice: Number(formData.costPrice) || 0,
    sellPrice: Number(formData.sellPrice) || 0,
  });

  return (
    <div className="min-h-screen bg-ink-950 text-mist-100 animate-fadeIn">
      <div className="mx-auto max-w-7xl px-3 sm:px-5 py-4 sm:py-5 space-y-4 pb-8 md:pb-10">
        {/* ══ 1. Intestazione + azione primaria (desktop) ══ */}
        <header className="flex items-center gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-brand-500/25 bg-brand-500/15 text-brand-300 sm:h-12 sm:w-12">
              <Package className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold tracking-tight text-mist-100 sm:text-xl">
                Magazzino &amp; Scorte
              </h1>
              <p className="mt-0.5 truncate text-[11px] text-mist-500 sm:text-xs">
                {currentUser?.displayName
                  ? `Operatore: ${currentUser.displayName}`
                  : 'Due magazzini separati: bar e cucina'}
              </p>
            </div>
          </div>

          <div className="hidden shrink-0 items-center gap-2 md:flex">
            <Btn variant="soft" onClick={handleImportCatalog}>
              <Download className="w-4 h-4" />
              Importa catalogo
            </Btn>
            <Btn variant="primary" onClick={handleOpenAddModal}>
              <Plus className="w-4 h-4" />
              Nuovo Articolo
            </Btn>
          </div>
        </header>

        {importMsg && (
          <div className="rounded-xl border border-mint-400/30 bg-mint-600/10 px-3.5 py-2.5 text-xs font-semibold text-mint-400">
            {importMsg}
          </div>
        )}

        {/* ══ 2. Selettore di magazzino ══ */}
        <DepotSwitch value={depot} onChange={setDepot} counts={depotCounts} />

        {/* ══ Selettore di vista ══ */}
        <nav className="flex items-center gap-1 overflow-x-auto scrollbar-none rounded-2xl border border-ink-700 bg-ink-900 p-1">
          <button
            type="button"
            onClick={() => setView('articoli')}
            className={`flex items-center gap-2 whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
              view === 'articoli'
                ? 'border border-brand-500/30 bg-brand-500/15 text-brand-300'
                : 'border-transparent text-mist-400 hover:bg-ink-800 hover:text-mist-100'
            }`}
          >
            <Boxes className="w-4 h-4" />
            Articoli
            <span className="tnum text-[10px] text-mist-500">{summary.total}</span>
          </button>
          <button
            type="button"
            onClick={() => setView('ordini')}
            className={`flex items-center gap-2 whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
              view === 'ordini'
                ? 'border border-brand-500/30 bg-brand-500/15 text-brand-300'
                : 'border-transparent text-mist-400 hover:bg-ink-800 hover:text-mist-100'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            Ordini
            <span className="tnum text-[10px] text-mist-500">{orderTotals.lines}</span>
          </button>
          <button
            type="button"
            onClick={() => setView('movimenti')}
            className={`flex items-center gap-2 whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
              view === 'movimenti'
                ? 'border border-brand-500/30 bg-brand-500/15 text-brand-300'
                : 'border-transparent text-mist-400 hover:bg-ink-800 hover:text-mist-100'
            }`}
          >
            <History className="w-4 h-4" />
            Movimenti
            <span className="tnum text-[10px] text-mist-500">{inventoryLogs.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setView('inventario')}
            className={`flex items-center gap-2 whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
              view === 'inventario'
                ? 'border border-brand-500/30 bg-brand-500/15 text-brand-300'
                : 'border-transparent text-mist-400 hover:bg-ink-800 hover:text-mist-100'
            }`}
          >
            <ClipboardCheck className="w-4 h-4" />
            Inventario fisico
          </button>
        </nav>

        {/* Conferma dell'ultima operazione di quadratura */}
        {inventorySaved && (
          <div className="flex items-center gap-2 rounded-xl border border-mint-400/30 bg-mint-600/15 px-3.5 py-2.5 text-xs font-bold text-mint-400">
            <Check className="w-4 h-4" />
            Inventario fisico aggiornato: rettifiche registrate nello storico.
          </div>
        )}

        {/* ══════════════════════════════════════════════════════
            VISTA: ARTICOLI
            ══════════════════════════════════════════════════════ */}
        {view === 'articoli' && (
          <>
            {/* ── 3. Banner di allerta (2 livelli) ── */}
            {outOfStockItems.length > 0 && (
              <AlertBanner
                tone="rose"
                icon={<AlertOctagon className="w-4 h-4" />}
                title={`${outOfStockItems.length} ${
                  outOfStockItems.length === 1 ? 'prodotto esaurito' : 'prodotti esauriti'
                }: da ordinare subito`}
                description={`Nel ${DEPOT_LABEL[depot]} la scorta è terminata: prepara l'ordine al fornitore.`}
                action={
                  <Btn variant="soft" size="sm" onClick={() => setView('ordini')}>
                    Ordini
                  </Btn>
                }
              />
            )}

            {lowStockItems.length > 0 && (
              <AlertBanner
                tone="amber"
                icon={<AlertTriangle className="w-4 h-4" />}
                title={`${lowStockItems.length} ${
                  lowStockItems.length === 1 ? 'prodotto in esaurimento' : 'prodotti in esaurimento'
                }`}
                description="Quantità sotto la soglia minima: da riordinare con il prossimo fornitore."
                action={
                  <Btn variant="soft" size="sm" onClick={() => setView('ordini')}>
                    Ordini
                  </Btn>
                }
              />
            )}

            {/* ── 4. Riepilogo numerico ── */}
            <div className="flex gap-3 overflow-x-auto scrollbar-none pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible sm:pb-0 lg:grid-cols-4">
              <div className="min-w-[10.5rem] flex-1">
                <Stat
                  label="Articoli"
                  value={summary.total}
                  tone="brand"
                  icon={<Boxes className="w-4 h-4" />}
                  sub={`Prodotti in ${DEPOT_SHORT[depot].toLowerCase()}`}
                />
              </div>
              <div
                className={`min-w-[10.5rem] flex-1 rounded-2xl ${
                  alertFilter === 'esauriti' ? 'ring-2 ring-rose-400/60' : ''
                }`}
              >
                <Stat
                  label="Esauriti"
                  value={summary.out}
                  tone={summary.out > 0 ? 'rose' : 'mint'}
                  icon={<AlertOctagon className="w-4 h-4" />}
                  sub="2° livello: da ordinare subito"
                  onClick={() =>
                    setAlertFilter((prev) => (prev === 'esauriti' ? 'tutti' : 'esauriti'))
                  }
                />
              </div>
              <div
                className={`min-w-[10.5rem] flex-1 rounded-2xl ${
                  alertFilter === 'in_esaurimento' ? 'ring-2 ring-amber-400/60' : ''
                }`}
              >
                <Stat
                  label="In esaurimento"
                  value={summary.low}
                  tone={summary.low > 0 ? 'amber' : 'mint'}
                  icon={<AlertTriangle className="w-4 h-4" />}
                  sub="1° livello: sotto soglia minima"
                  onClick={() =>
                    setAlertFilter((prev) => (prev === 'in_esaurimento' ? 'tutti' : 'in_esaurimento'))
                  }
                />
              </div>
              <div className="min-w-[10.5rem] flex-1">
                <Stat
                  label="Valore magazzino"
                  value={
                    summary.value > 0 ? (
                      <Amount
                        value={summary.value}
                        size="lg"
                        tone="mint"
                        className="!text-xl sm:!text-2xl"
                      />
                    ) : (
                      '—'
                    )
                  }
                  tone="mint"
                  icon={<Layers className="w-4 h-4" />}
                  sub="Valutato a costo di acquisto"
                />
              </div>
            </div>

            {/* ── 5. Toolbar: ricerca + filtri ── */}
            <div
              className="sticky z-30 -mx-3 border-b border-ink-800 bg-ink-950/95 px-3 py-3 backdrop-blur-md sm:-mx-5 sm:px-5"
              style={{ top: 'calc(3.5rem + var(--sea-safe-t, 0px))' }}
            >
              <div className="flex items-center gap-2">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 w-4 h-4 -translate-y-1/2 text-mist-500" />
                  <Input
                    type="text"
                    placeholder="Cerca articolo o fornitore..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="!pl-9 !pr-9"
                  />
                  {searchTerm && (
                    <button
                      type="button"
                      onClick={() => setSearchTerm('')}
                      aria-label="Azzera ricerca"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-mist-500 transition-colors hover:text-mist-100"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <Select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
                  className="!w-auto shrink-0"
                  small
                  aria-label="Filtra per tipologia"
                >
                  <option value="tutti">Tutti i tipi</option>
                  <option value="materiale">Materiali</option>
                  <option value="prodotto">Prodotti</option>
                </Select>
              </div>

              <div className="-mx-1 mt-2.5 flex items-center gap-1.5 overflow-x-auto scrollbar-none px-1 pb-0.5">
                <span className="shrink-0 text-[11px] font-bold uppercase tracking-wide text-mist-500">
                  Allerta
                </span>
                <FilterChip
                  active={alertFilter === 'tutti'}
                  onClick={() => setAlertFilter('tutti')}
                >
                  Tutte
                </FilterChip>
                <FilterChip
                  active={alertFilter === 'in_esaurimento'}
                  onClick={() =>
                    setAlertFilter((prev) => (prev === 'in_esaurimento' ? 'tutti' : 'in_esaurimento'))
                  }
                >
                  <AlertTriangle className="mr-1 -mt-0.5 inline h-3 w-3" />
                  In esaurimento ({summary.low})
                </FilterChip>
                <FilterChip
                  active={alertFilter === 'esauriti'}
                  onClick={() =>
                    setAlertFilter((prev) => (prev === 'esauriti' ? 'tutti' : 'esauriti'))
                  }
                >
                  <AlertOctagon className="mr-1 -mt-0.5 inline h-3 w-3" />
                  Esauriti ({summary.out})
                </FilterChip>

                <span className="w-px h-5 bg-ink-700 shrink-0" />

                <span className="shrink-0 text-[11px] font-bold uppercase tracking-wide text-mist-500">
                  Categoria
                </span>
                <FilterChip
                  active={selectedCategory === 'tutti'}
                  onClick={() => setSelectedCategory('tutti')}
                >
                  Tutte
                </FilterChip>
                {CATEGORIES.map((cat) => (
                  <FilterChip
                    key={cat.value}
                    active={selectedCategory === cat.value}
                    onClick={() => setSelectedCategory(cat.value)}
                  >
                    {cat.short}
                  </FilterChip>
                ))}
              </div>
            </div>

            {/* ── 6. Elenco articoli ── */}
            <Card className="p-2 sm:p-3">
              {filteredItems.length === 0 ? (
                depotItems.length === 0 ? (
                  <EmptyState
                    icon={<Package className="w-6 h-6" />}
                    title={`${DEPOT_LABEL[depot]} è vuoto.`}
                    description="Registra il primo articolo per iniziare a monitorare giacenze, soglie e consumi."
                    action={
                      <Btn variant="primary" onClick={handleOpenAddModal}>
                        <Plus className="w-4 h-4" />
                        Nuovo Articolo
                      </Btn>
                    }
                  />
                ) : (
                  <EmptyState
                    icon={<Search className="w-6 h-6" />}
                    title="Nessun articolo corrisponde ai filtri."
                    description="Prova a cambiare ricerca, tipologia o categoria per ritrovare quello che cerchi."
                    action={
                      <Btn variant="soft" onClick={resetFilters}>
                        <X className="w-4 h-4" />
                        Azzera i filtri
                      </Btn>
                    }
                  />
                )
              ) : (
                <>
                  <div className="divide-y divide-ink-700">
                    {filteredItems.map((item) => (
                      <ItemRow
                        key={item.id}
                        item={item}
                        onQuickAdjust={applyQuickAdjust}
                        onManualAdjust={handleOpenManualAdjust}
                        onEdit={handleOpenEditModal}
                        onDelete={handleDeleteItem}
                      />
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-3 px-2 pt-3 text-[11px] text-mist-500">
                    <span>
                      {filteredItems.length} di {depotItems.length} articoli
                      {hasActiveFilters ? ' · filtri attivi' : ''}
                    </span>
                    {hasActiveFilters && (
                      <Btn variant="ghost" size="sm" onClick={resetFilters}>
                        <X className="w-3.5 h-3.5" />
                        Azzera filtri
                      </Btn>
                    )}
                  </div>
                </>
              )}
            </Card>
          </>
        )}

        {/* ══════════════════════════════════════════════════════
            VISTA: ORDINI AL FORNITORE
            ══════════════════════════════════════════════════════ */}
        {view === 'ordini' && (
          <OrderListView
            groups={orderGroups}
            depot={depot}
            quantities={orderQuantities}
            onChangeQuantity={handleChangeOrderQuantity}
            onCopy={handleCopyOrderList}
            copied={copied}
            totals={orderTotals}
          />
        )}

        {/* ══════════════════════════════════════════════════════
            VISTA: MOVIMENTI
            ══════════════════════════════════════════════════════ */}
        {view === 'movimenti' && (
          <Card className="p-3 sm:p-4">
            <SectionTitle
              action={
                <Badge tone="neutral">
                  {filteredLogs.length} di {inventoryLogs.length}
                </Badge>
              }
            >
              Registro Movimenti di Magazzino
            </SectionTitle>
            <p className="mt-1 text-xs text-mist-500">
              Storico completo di chi ha modificato le quantità, quando e per quale motivo.
            </p>

            <div className="-mx-1 mt-3 flex items-center gap-1.5 overflow-x-auto scrollbar-none px-1 pb-0.5">
              {CHANGE_TYPES.map((ct) => (
                <FilterChip
                  key={ct.value}
                  active={changeFilter === ct.value}
                  onClick={() => {
                    setChangeFilter(ct.value);
                    setLogLimit(50);
                  }}
                >
                  {ct.label}
                </FilterChip>
              ))}
            </div>

            {filteredLogs.length === 0 ? (
              <EmptyState
                icon={<History className="w-6 h-6" />}
                title="Nessun movimento registrato."
                description="I carichi, gli scarichi e le rettifiche di magazzino compariranno qui."
              />
            ) : (
              <>
                <div className="mt-3 divide-y divide-ink-700">
                  {filteredLogs.slice(0, logLimit).map((log) => (
                    <div key={log.id} className="flex items-start gap-3 py-3">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                          log.deltaQuantity >= 0
                            ? 'border-mint-400/25 bg-mint-600/15 text-mint-400'
                            : 'border-rose-400/25 bg-rose-600/15 text-rose-400'
                        }`}
                      >
                        {log.deltaQuantity >= 0 ? (
                          <ArrowUpRight className="w-4 h-4" />
                        ) : (
                          <ArrowDownRight className="w-4 h-4" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="min-w-0 max-w-full truncate text-sm font-bold text-mist-100">
                            {log.itemName}
                          </span>
                          <ChangeBadge type={log.changeType} />
                        </div>

                        <div className="mt-0.5 text-[11px] break-words text-mist-400">
                          {log.reason || 'Movimento magazzino'}
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-mist-500">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {formatDateTime(log.timestamp)}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Scale className="w-3 h-3" />
                            {log.userName || 'Operatore'}
                          </span>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div
                          className={`tnum font-mono text-sm font-bold ${
                            log.deltaQuantity >= 0 ? 'text-mint-400' : 'text-rose-400'
                          }`}
                        >
                          {log.deltaQuantity >= 0
                            ? `+${formatQty(log.deltaQuantity)}`
                            : formatQty(log.deltaQuantity)}
                        </div>
                        <div className="text-[11px] text-mist-500">
                          Giacenza {formatQty(log.finalQuantity)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {filteredLogs.length > logLimit && (
                  <div className="mt-3 flex justify-center">
                    <Btn
                      variant="soft"
                      size="sm"
                      onClick={() => setLogLimit((prev) => prev + 50)}
                    >
                      Mostra altri {Math.min(50, filteredLogs.length - logLimit)} movimenti
                    </Btn>
                  </div>
                )}
              </>
            )}
          </Card>
        )}

        {/* ══════════════════════════════════════════════════════
            VISTA: INVENTARIO FISICO
            ══════════════════════════════════════════════════════ */}
        {view === 'inventario' && (
          <Card className="p-3 sm:p-4">
            <SectionTitle
              action={
                <Btn
                  variant="success"
                  size="sm"
                  onClick={handleApplyPhysicalInventory}
                  disabled={physicalDiffCount === 0}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Salva Rettifiche
                </Btn>
              }
            >
              Verifica &amp; Quadratura · {DEPOT_LABEL[depot]}
            </SectionTitle>

            <p className="mt-1 text-xs text-mist-500">
              Inserisci il conteggio reale fatto a mano: il sistema calcola le differenze e
              rettifica le giacenze del magazzino selezionato.
            </p>

            <div className="mt-3">
              <Field label="Note sulla verifica">
                <Input
                  type="text"
                  value={physicalNotes}
                  onChange={(e) => setPhysicalNotes(e.target.value)}
                  placeholder="Es. Inventario mensile fine mese, controllo celle frigorifere"
                />
              </Field>
            </div>

            {depotItems.length === 0 ? (
              <EmptyState
                icon={<ClipboardCheck className="w-6 h-6" />}
                title="Nessun articolo da verificare."
                description={`Registra prima gli articoli nel ${DEPOT_LABEL[depot]}, poi potrai quadrare le giacenze.`}
              />
            ) : (
              <div className="mt-4 divide-y divide-ink-700">
                {depotItems.map((item) => {
                  const counted = physicalCounts[item.id] ?? item.currentQuantity;
                  const diff = counted - item.currentQuantity;
                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-bold text-mist-100">{item.name}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-mist-500">
                          <span className="capitalize">{item.type}</span>
                          <span className="inline-flex items-center gap-1">
                            <Tag className="w-3 h-3" />
                            {CATEGORY_LABEL[item.category]}
                          </span>
                        </div>
                      </div>

                      <div className="text-left sm:text-right">
                        <div className="section-title">A sistema</div>
                        <div className="tnum text-sm font-bold text-mist-300">
                          {formatQty(item.currentQuantity)}{' '}
                          <span className="text-[11px] font-normal text-mist-500">{item.unit}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          step="0.5"
                          value={counted}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            setPhysicalCounts((prev) => ({ ...prev, [item.id]: val }));
                          }}
                          className="tnum w-20 !font-mono !font-bold"
                          aria-label={`Conteggio fisico di ${item.name}`}
                        />
                        <span className="text-xs text-mist-500">{item.unit}</span>
                      </div>

                      <div className="shrink-0 sm:w-28 sm:text-right">
                        {diff === 0 ? (
                          <Badge tone="mint">Quadratura OK</Badge>
                        ) : diff > 0 ? (
                          <Badge tone="brand">Eccedenza +{formatQty(diff)}</Badge>
                        ) : (
                          <Badge tone="rose">Ammanco {formatQty(diff)}</Badge>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        )}

        {/* Spazio per l'azione primaria mobile (barra + safe area) */}
        <div
          aria-hidden="true"
          className="md:hidden safe-b"
          style={{ height: 'calc(8.5rem + var(--sea-safe-b))' }}
        />
      </div>

      {/* ══ 7. Azione primaria mobile (sopra la barra di navigazione) ══ */}
      <div
        className="md:hidden fixed inset-x-0 z-30"
        style={{
          bottom: 'calc(4rem + var(--sea-safe-b))',
          paddingLeft: 'calc(0.75rem + var(--sea-safe-l))',
          paddingRight: 'calc(0.75rem + var(--sea-safe-r))',
        }}
      >
        {/* sfumatura per staccare il pulsante dal contenuto che scorre */}
        <div className="pointer-events-none absolute inset-x-0 -top-6 h-6 bg-gradient-to-t from-ink-950 to-transparent" />
        <div className="flex items-center gap-2">
          <Btn variant="soft" size="lg" onClick={handleImportCatalog} className="!px-3">
            <Download className="w-5 h-5" />
          </Btn>
          <Btn variant="primary" size="lg" full onClick={handleOpenAddModal}>
            <Plus className="w-5 h-5" />
            <span>Nuovo Articolo</span>
          </Btn>
        </div>
      </div>

      {/* ══ Notifica temporanea (copia lista ordini) ══ */}
      {toast && (
        <div
          className="fixed inset-x-0 z-50 flex justify-center px-4"
          style={{ bottom: 'calc(6rem + var(--sea-safe-b))' }}
        >
          <div
            className={`pointer-events-none flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold shadow-xl animate-slideUp ${
              toast.tone === 'mint'
                ? 'border-mint-400/30 bg-ink-800 text-mint-400'
                : 'border-rose-400/30 bg-ink-800 text-rose-400'
            }`}
          >
            {toast.tone === 'mint' ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <AlertTriangle className="w-4 h-4" />
            )}
            {toast.text}
          </div>
        </div>
      )}

      {/* ══ MODALE: aggiunta / modifica articolo ══ */}
      <Modal
        open={isAddEditModalOpen}
        onClose={() => setIsAddEditModalOpen(false)}
        size="lg"
        title={editingItem ? 'Modifica Articolo' : 'Registra Nuovo Articolo'}
        subtitle={
          editingItem
            ? 'Aggiorna i dati dell’articolo registrato in magazzino.'
            : 'Inserisci un nuovo articolo da monitorare tra le scorte.'
        }
        footer={
          <span className="mr-auto text-[11px] text-mist-500">
            I campi contrassegnati con * sono obbligatori.
          </span>
        }
      >
        <form onSubmit={handleSaveAddEdit} className="space-y-4 text-xs sm:text-sm">
          {/* Magazzino di appartenenza */}
          <FormSection title="Magazzino di appartenenza">
            <div className="grid grid-cols-2 gap-2">
              {DEPOTS.map((d) => {
                const Icon = DEPOT_ICON[d];
                const active = formData.depot === d;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setFormData({ ...formData, depot: d })}
                    className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 font-bold transition ${
                      active
                        ? 'border-brand-500/50 bg-brand-500/15 text-brand-300'
                        : 'border-ink-700 bg-ink-900 text-mist-500 hover:text-mist-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {DEPOT_LABEL[d]}
                  </button>
                );
              })}
            </div>
          </FormSection>

          {/* Tipologia: materiale vs prodotto */}
          <FormSection title="Tipologia articolo">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFormData({ ...formData, type: 'materiale' })}
                className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 font-bold transition ${
                  formData.type === 'materiale'
                    ? 'border-brand-500/50 bg-brand-500/15 text-brand-300'
                    : 'border-ink-700 bg-ink-900 text-mist-500 hover:text-mist-300'
                }`}
              >
                <Boxes className="w-4 h-4" />
                Materia prima
              </button>
              <button
                type="button"
                onClick={() => setFormData({ ...formData, type: 'prodotto' })}
                className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 font-bold transition ${
                  formData.type === 'prodotto'
                    ? 'border-brand-500/50 bg-brand-500/15 text-brand-300'
                    : 'border-ink-700 bg-ink-900 text-mist-500 hover:text-mist-300'
                }`}
              >
                <Package className="w-4 h-4" />
                Prodotto finito
              </button>
            </div>
          </FormSection>

          {/* Nome */}
          <Field label="Nome dell'Articolo *">
            <Input
              type="text"
              required
              placeholder="Es. Farina Caputo 00, Mozzarella di Bufala, Birra Moretti..."
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            />
          </Field>

          {/* Categoria & unità di misura */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Categoria">
              <Select
                value={formData.category}
                onChange={(e) =>
                  setFormData({ ...formData, category: e.target.value as ItemCategory })
                }
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.label}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Unità di Misura">
              <Select
                value={formData.unit}
                onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
              >
                {UNITS.map((u) => (
                  <option key={u.value} value={u.value}>
                    {u.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {/* Quantità attuale */}
          <Field label="Quantità Attuale">
            <Input
              type="number"
              step="0.1"
              min="0"
              required
              value={formData.currentQuantity}
              onChange={(e) =>
                setFormData({ ...formData, currentQuantity: parseFloat(e.target.value) || 0 })
              }
              className="tnum font-mono font-bold"
            />
          </Field>

          {/* Soglie di allerta (2 livelli) + quantità da ordinare */}
          <FormSection title="Allerte e riordino">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                label="Soglia minima (1° livello)"
                hint="Sotto questa quantità il prodotto è in esaurimento."
              >
                <Input
                  type="number"
                  step="0.1"
                  min="0"
                  required
                  value={formData.minThreshold}
                  onChange={(e) =>
                    setFormData({ ...formData, minThreshold: parseFloat(e.target.value) || 0 })
                  }
                  className="tnum font-mono font-bold"
                />
              </Field>

              <Field
                label="Soglia critica (2° livello)"
                hint="Vuoto = usa la soglia minima. 0 = esaurito solo a zero."
              >
                <Input
                  type="number"
                  step="0.1"
                  min="0"
                  value={formData.criticalThreshold}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      criticalThreshold: e.target.value === '' ? '' : parseFloat(e.target.value) || 0,
                    })
                  }
                  className="tnum font-mono font-bold"
                />
              </Field>
            </div>

            <div className="mt-3">
              <Field
                label="Quantità da ordinare (default)"
                hint="Usata come suggerimento nella lista ordini al fornitore."
              >
                <Input
                  type="number"
                  step="0.1"
                  min="0"
                  value={formData.orderQuantity}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      orderQuantity: e.target.value === '' ? '' : parseFloat(e.target.value) || 0,
                    })
                  }
                  className="tnum font-mono font-bold"
                />
              </Field>
            </div>

            {/* Anteprima dello stato con le soglie impostate */}
            <div className="surface-raised mt-3 flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
              <span className="section-title">Stato previsto</span>
              <StatusBadge status={previewStatus.status} label={previewStatus.label} />
            </div>
          </FormSection>

          {/* Fornitore & data di scadenza */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Fornitore">
              <Input
                type="text"
                placeholder="Es. Molino Caputo, Caseificio..."
                value={formData.supplier}
                onChange={(e) => setFormData({ ...formData, supplier: e.target.value })}
              />
            </Field>

            <Field label="Data Scadenza (facoltativa)">
              <Input
                type="date"
                value={formData.expirationDate}
                onChange={(e) => setFormData({ ...formData, expirationDate: e.target.value })}
              />
            </Field>
          </div>

          {/* Prezzi */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Costo Acquisto Fornitore (€)">
              <Input
                type="number"
                step="0.05"
                min="0"
                value={formData.costPrice}
                onChange={(e) =>
                  setFormData({ ...formData, costPrice: parseFloat(e.target.value) || 0 })
                }
                className="tnum font-mono font-bold"
              />
            </Field>

            {formData.type === 'prodotto' && (
              <Field label="Prezzo Vendita al Pubblico (€)">
                <Input
                  type="number"
                  step="0.10"
                  min="0"
                  value={formData.sellPrice}
                  onChange={(e) =>
                    setFormData({ ...formData, sellPrice: parseFloat(e.target.value) || 0 })
                  }
                  className="tnum font-mono font-bold text-mint-400"
                />
              </Field>
            )}
          </div>

          {/* Note */}
          <Field label="Note & Istruzioni di Conservazione">
            <Textarea
              rows={2}
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              placeholder="Note, posizione in magazzino (es. Scaffale A2, Cella 4°C)..."
            />
          </Field>

          {/* Azioni */}
          <div className="flex items-center justify-end gap-2 border-t border-ink-700 pt-3">
            <Btn variant="ghost" type="button" onClick={() => setIsAddEditModalOpen(false)}>
              Annulla
            </Btn>
            <Btn variant="primary" type="submit">
              {editingItem ? 'Salva Modifiche' : 'Registra Articolo'}
            </Btn>
          </div>
        </form>
      </Modal>

      {/* ══ MODALE: rettifica manuale quantità ══ */}
      <Modal
        open={!!quickAdjustModalItem}
        onClose={() => setQuickAdjustModalItem(null)}
        size="sm"
        title={`Rettifica Scorta: ${quickAdjustModalItem?.name ?? ''}`}
        subtitle={
          quickAdjustModalItem
            ? `Giacenza attuale: ${formatQty(quickAdjustModalItem.currentQuantity)} ${quickAdjustModalItem.unit}`
            : undefined
        }
        footer={
          <>
            <Btn variant="ghost" onClick={() => setQuickAdjustModalItem(null)}>
              Annulla
            </Btn>
            <Btn variant="primary" onClick={handleConfirmQuickAdjust} disabled={adjustDelta === 0}>
              Conferma Movimento
            </Btn>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          <Field
            label="Variazione Quantità"
            hint="Numero negativo per uno scarico, positivo per un carico."
          >
            <div className="flex items-center gap-2">
              <Input
                type="number"
                step="0.5"
                value={adjustDelta}
                onChange={(e) => setAdjustDelta(parseFloat(e.target.value) || 0)}
                className="tnum font-mono font-bold"
              />
              <span className="text-xs font-bold text-mist-500">{quickAdjustModalItem?.unit}</span>
            </div>
          </Field>

          <Field label="Causale / Motivo">
            <Input
              type="text"
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              placeholder="Es. Consegna fornitore, scarto, consumo..."
            />
          </Field>

          <div className="surface-raised p-3 text-xs text-mist-300">
            Nuova giacenza finale prevista:{' '}
            <span className="tnum font-bold text-brand-300">
              {formatQty(
                Math.max(0, (quickAdjustModalItem?.currentQuantity ?? 0) + adjustDelta)
              )}{' '}
              {quickAdjustModalItem?.unit}
            </span>
          </div>
        </div>
      </Modal>
    </div>
  );
};
