// ═══════════════════════════════════════════════════════════════════
// 📦 Logica delle scorte condivisa (magazzino bar / magazzino cucina)
//
// Un unico posto per decidere:
//   • in quale magazzino sta un prodotto (con migrazione automatica)
//   • se è tutto bene / in esaurimento / esaurito (2 livelli di allerta)
//   • quanto ordinare al fornitore (lista ordini)
//
// Usata da MagazzinoView, CucinaMagazzinoView, CassaView e dalla dashboard.
// ═══════════════════════════════════════════════════════════════════

import type { Depot, InventoryItem, ItemCategory, StockStatus } from '../types';

export type StatusTone = 'mint' | 'amber' | 'rose' | 'neutral';

export interface StockStatusInfo {
  status: StockStatus;
  label: string;
  tone: StatusTone;
  /** ordine di urgenza: 0 = da ordinare subito, 2 = tutto ok */
  urgency: 0 | 1 | 2;
}

/**
 * 🏪 Magazzino di default per un prodotto esistente (senza `depot`).
 *
 * Migrazione automatica: le bevande e i prodotti finiti vanno al bar,
 * cibo e packaging in cucina; pulizia → bar (dispensa bar).
 */
export function defaultDepot(item: {
  depot?: Depot;
  category?: ItemCategory;
  type?: string;
}): Depot {
  if (item.depot === 'bar' || item.depot === 'cucina') return item.depot;
  switch (item.category) {
    case 'bevande':
      return 'bar';
    case 'cibo':
    case 'packaging':
      return 'cucina';
    case 'pulizia':
    case 'altro':
    default:
      return 'bar';
  }
}

/** 🔔 Soglia di allerta "esaurito" (2° livello). */
export function criticalLevelOf(item: InventoryItem): number {
  if (typeof item.criticalThreshold === 'number') return item.criticalThreshold;
  return item.minThreshold ?? 0;
}

/**
 * 🔔 Stato della scorta con DUE livelli:
 *   • esaurito      → quantità ≤ soglia critica (o 0)
 *   • quasi finito  → quantità ≤ soglia minima
 *   • ok            → tutto bene
 */
export function getStockStatus(item: InventoryItem): StockStatusInfo {
  const qty = Number(item.currentQuantity) || 0;
  const critical = criticalLevelOf(item);
  const min = Number(item.minThreshold) || 0;

  if (qty <= 0 || (critical > 0 && qty <= critical)) {
    return { status: 'esaurito', label: 'Esaurito', tone: 'rose', urgency: 0 };
  }
  if (qty <= min) {
    return { status: 'quasi_finito', label: 'In esaurimento', tone: 'amber', urgency: 1 };
  }
  return { status: 'ok', label: 'Disponibile', tone: 'mint', urgency: 2 };
}

/** Prodotti da riordinare urgentemente (esauriti o sotto soglia). */
export function itemsNeedingOrder(items: InventoryItem[]): InventoryItem[] {
  return items
    .filter((i) => getStockStatus(i).urgency < 2)
    .sort((a, b) => getStockStatus(a).urgency - getStockStatus(b).urgency || a.name.localeCompare(b.name));
}

/**
 * 📋 Lista ordini al fornitore: raggruppa per fornitore e calcola
 * la quantità da ordinare (orderQuantity o il riempimento fino al
 * doppio della soglia minima).
 */
export interface OrderLine {
  item: InventoryItem;
  suggested: number;
  status: StockStatusInfo;
}

export interface OrderGroup {
  supplier: string;
  lines: OrderLine[];
  totalUnits: number;
  estimatedCost: number;
}

export function buildOrderList(items: InventoryItem[]): OrderGroup[] {
  const bySupplier = new Map<string, OrderLine[]>();

  for (const item of itemsNeedingOrder(items)) {
    const status = getStockStatus(item);
    const target = (Number(item.minThreshold) || 0) * 2;
    const suggested =
      Number(item.orderQuantity) > 0
        ? Number(item.orderQuantity)
        : Math.max(1, Math.ceil(target - (Number(item.currentQuantity) || 0)));

    const supplier = (item.supplier || 'Senza fornitore').trim() || 'Senza fornitore';
    const list = bySupplier.get(supplier) || [];
    list.push({ item, suggested, status });
    bySupplier.set(supplier, list);
  }

  return Array.from(bySupplier.entries())
    .map(([supplier, lines]) => ({
      supplier,
      lines,
      totalUnits: lines.reduce((s, l) => s + l.suggested, 0),
      estimatedCost: lines.reduce(
        (s, l) => s + l.suggested * (Number(l.item.costPrice) || 0),
        0
      ),
    }))
    .sort((a, b) => a.supplier.localeCompare(b.supplier));
}

/** 📊 Riepilogo per un magazzino. */
export interface StockSummary {
  total: number;
  low: number;
  out: number;
  value: number;
}

export function summarizeStock(items: InventoryItem[]): StockSummary {
  let low = 0;
  let out = 0;
  let value = 0;
  for (const item of items) {
    const s = getStockStatus(item);
    if (s.status === 'esaurito') out++;
    else if (s.status === 'quasi_finito') low++;
    value += (Number(item.currentQuantity) || 0) * (Number(item.costPrice) || 0);
  }
  return { total: items.length, low, out, value };
}

/** 🏪 Divide gli articoli per magazzino (con la migrazione automatica). */
export function splitByDepot(items: InventoryItem[]): Record<Depot, InventoryItem[]> {
  const out: Record<Depot, InventoryItem[]> = { bar: [], cucina: [] };
  for (const item of items) {
    out[defaultDepot(item)].push(item);
  }
  return out;
}
