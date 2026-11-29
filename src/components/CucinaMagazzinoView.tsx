/**
 * 🍳 CUCINA — due cose, e solo due:
 *
 *   1. 🧾 LAVORO: la lavagna degli ordini da preparare (per tavolo),
 *      con gli stati Ordinato → In preparazione → Pronto → Servito.
 *      È qui che lo chef lavora: niente menu, niente impostazioni.
 *
 *   2. 📦 CONSUMO: la dispensa della cucina con pulsanti grandi
 *      (−1 / −5 / +5) perché col telefono in mano si deve poter
 *      scalare una farina in due secondi.
 *
 * La gestione completa del magazzino (carichi, fornitori, lista ordini,
 * inventario fisico) sta nella schermata "Magazzino": qui non viene
 * duplicata, per non confondere chi lavora in cucina.
 */

import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import {
  AlertTriangle,
  BellRing,
  Check,
  ChefHat,
  ChevronRight,
  Clock,
  Flame,
  Minus,
  Plus,
  RefreshCw,
  Search,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { OrderItem, OrderItemStatus, OrderItemDestination } from '../types';
import { getStockStatus, splitByDepot } from '../utils/stock';
import { Badge, Btn, Card, EmptyState, Input } from './ui';

type BoardFilter = 'attivi' | 'pronti' | 'tutti';

interface KitchenLine {
  tableId: string;
  tableName: string;
  item: OrderItem;
}

const STATUS_STEPS: { key: OrderItemStatus; label: string }[] = [
  { key: 'ordinato', label: 'Ordinato' },
  { key: 'in_preparazione', label: 'In preparazione' },
  { key: 'pronto', label: 'Pronto' },
  { key: 'servito', label: 'Servito' },
];

const STATUS_TONE: Record<OrderItemStatus, 'brand' | 'amber' | 'mint' | 'neutral'> = {
  ordinato: 'brand',
  in_preparazione: 'amber',
  pronto: 'mint',
  servito: 'neutral',
};

const DEST_LABEL: Record<OrderItemDestination, string> = {
  bar: 'Bar',
  cucina: 'Cucina',
  cassa: 'Banco',
};

export const CucinaMagazzinoView: React.FC = () => {
  const { tables, inventory, adjustQuantity, updateOrderItemStatus } = useApp();

  const [boardFilter, setBoardFilter] = useState<BoardFilter>('attivi');
  const [searchTerm, setSearchTerm] = useState('');
  const [consumeSearch, setConsumeSearch] = useState('');

  // ── 1. LAVORO: ordini da preparare ───────────────────────────────────────
  const allKitchenLines = useMemo<KitchenLine[]>(() => {
    const out: KitchenLine[] = [];
    for (const tbl of tables) {
      if (tbl.status === 'libero') continue;
      for (const item of tbl.currentOrderItems || []) {
        if (item.destination !== 'cucina') continue;
        if (item.status === 'servito') continue;
        out.push({ tableId: tbl.id, tableName: tbl.name, item });
      }
    }
    return out.sort((a, b) =>
      String(a.item.addedAt).localeCompare(String(b.item.addedAt))
    );
  }, [tables]);

  const boardLines = useMemo(() => {
    if (boardFilter === 'attivi') {
      return allKitchenLines.filter((l) => l.item.status !== 'pronto');
    }
    if (boardFilter === 'pronti') {
      return allKitchenLines.filter((l) => l.item.status === 'pronto');
    }
    return allKitchenLines;
  }, [allKitchenLines, boardFilter]);

  const linesByTable = useMemo(() => {
    const map = new Map<string, { tableName: string; lines: KitchenLine[] }>();
    for (const line of boardLines) {
      const entry = map.get(line.tableId) || { tableName: line.tableName, lines: [] };
      entry.lines.push(line);
      map.set(line.tableId, entry);
    }
    return Array.from(map.entries());
  }, [boardLines]);

  const counts = useMemo(
    () => ({
      attivi: allKitchenLines.filter((l) => l.item.status !== 'pronto').length,
      pronti: allKitchenLines.filter((l) => l.item.status === 'pronto').length,
    }),
    [allKitchenLines]
  );

  const advanceStatus = (tableId: string, itemId: string, current: OrderItemStatus) => {
    const idx = STATUS_STEPS.findIndex((s) => s.key === current);
    const next = STATUS_STEPS[Math.min(idx + 1, STATUS_STEPS.length - 1)];
    updateOrderItemStatus(tableId, itemId, next.key);
  };

  // ── 2. CONSUMO: dispensa cucina ──────────────────────────────────────────
  const cucinaItems = useMemo(() => splitByDepot(inventory).cucina, [inventory]);

  const kitchenAlerts = useMemo(
    () => cucinaItems.filter((i) => getStockStatus(i).status !== 'ok'),
    [cucinaItems]
  );

  const consumeList = useMemo(() => {
    const q = consumeSearch.trim().toLowerCase();
    const base = q
      ? cucinaItems.filter(
          (i) =>
            i.name.toLowerCase().includes(q) ||
            (i.supplier || '').toLowerCase().includes(q)
        )
      : cucinaItems;
    // prima quelli in esaurimento, poi in esaurimento, poi per nome
    return [...base].sort((a, b) => {
      const sa = getStockStatus(a).urgency;
      const sb = getStockStatus(b).urgency;
      if (sa !== sb) return sa - sb;
      return a.name.localeCompare(b.name);
    });
  }, [cucinaItems, consumeSearch]);

  return (
    <div className="min-h-screen bg-ink-950 text-mist-100 animate-fadeIn">
      <div className="mx-auto max-w-7xl px-3 sm:px-6 py-4 sm:py-5 space-y-4 sm:space-y-6">
        {/* ── Intestazione ── */}
        <Card className="p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-11 w-11 shrink-0 rounded-2xl bg-brand-500/15 text-brand-300 border border-brand-500/25 flex items-center justify-center">
              <ChefHat className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-mist-100">
                Cucina
              </h1>
              <p className="mt-0.5 text-xs text-mist-500">
                Ordini da preparare e dispensa della cucina.
              </p>
            </div>
          </div>

          {counts.attivi > 0 ? (
            <div className="flex items-center gap-2 rounded-xl bg-amber-600/15 border border-amber-400/30 px-3.5 py-2.5 text-xs font-bold text-amber-400">
              <BellRing className="w-4 h-4" />
              <span>{counts.attivi} ordini da preparare</span>
            </div>
          ) : counts.pronti > 0 ? (
            <div className="flex items-center gap-2 rounded-xl bg-mint-600/15 border border-mint-400/30 px-3.5 py-2.5 text-xs font-bold text-mint-400">
              <Check className="w-4 h-4" />
              <span>{counts.pronti} pronti da servire</span>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl bg-ink-800 border border-ink-600 px-3.5 py-2.5 text-xs font-bold text-mist-400">
              <UtensilsCrossed className="w-4 h-4" />
              <span>Nessun ordine in arrivo</span>
            </div>
          )}
        </Card>

        {/* ── LAVORO: lavagna ordini ── */}
        <Card className="p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-brand-300" />
              <h2 className="text-sm font-bold text-mist-100">Ordini da preparare</h2>
            </div>

            <div className="flex items-center gap-1.5">
              {(
                [
                  { key: 'attivi' as BoardFilter, label: `Da fare (${counts.attivi})` },
                  { key: 'pronti' as BoardFilter, label: `Pronti (${counts.pronti})` },
                  { key: 'tutti' as BoardFilter, label: 'Tutti' },
                ]
              ).map((f) => (
                <Btn
                  key={f.key}
                  variant={boardFilter === f.key ? 'primary' : 'soft'}
                  size="sm"
                  onClick={() => setBoardFilter(f.key)}
                  className="whitespace-nowrap"
                >
                  {f.label}
                </Btn>
              ))}
            </div>
          </div>

          {linesByTable.length === 0 ? (
            <EmptyState
              icon={<UtensilsCrossed className="w-6 h-6" />}
              title={
                boardFilter === 'pronti'
                  ? 'Nessun piatto pronto.'
                  : 'Nessun ordine da preparare.'
              }
              description="Gli ordini della cucina arrivano qui automaticamente quando il cameriere aggiunge prodotti al tavolo."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {linesByTable.map(([tableId, group]) => (
                <div
                  key={tableId}
                  className="rounded-2xl border border-ink-700 bg-ink-850 p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-bold text-mist-100 truncate">
                        {group.tableName}
                      </span>
                      <Badge tone="brand">{group.lines.length}</Badge>
                    </div>
                    <span className="text-[10px] text-mist-500 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {group.lines[0]?.item.addedAt}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {group.lines.map((line) => (
                      <div
                        key={line.item.id}
                        className="flex items-center gap-2 rounded-xl border border-ink-700 bg-ink-900 px-2.5 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-mist-100 truncate">
                            {line.item.quantity}× {line.item.name}
                          </div>
                          {line.item.notes && (
                            <div className="text-[10px] text-amber-400 truncate">
                              {line.item.notes}
                            </div>
                          )}
                          <div className="mt-0.5">
                            <Badge tone={STATUS_TONE[line.item.status]}>
                              {STATUS_STEPS.find((s) => s.key === line.item.status)?.label}
                            </Badge>
                          </div>
                        </div>

                        <Btn
                          variant="soft"
                          size="sm"
                          onClick={() =>
                            advanceStatus(tableId, line.item.id, line.item.status)
                          }
                          className="shrink-0 !px-2.5"
                          title="Avanza stato"
                        >
                          {line.item.status === 'ordinato' ? (
                            <>
                              <Flame className="w-3.5 h-3.5" />
                              Prepara
                            </>
                          ) : line.item.status === 'in_preparazione' ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              Pronto
                            </>
                          ) : line.item.status === 'pronto' ? (
                            <>
                              <RefreshCw className="w-3.5 h-3.5" />
                              Servito
                            </>
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                        </Btn>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* ── CONSUMO: dispensa cucina ── */}
        <Card className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <UtensilsCrossed className="w-4 h-4 text-brand-300" />
              <h2 className="text-sm font-bold text-mist-100">Dispensa cucina</h2>
              {kitchenAlerts.length > 0 && (
                <span className="flex items-center gap-1 rounded-lg bg-amber-600/15 border border-amber-400/30 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                  <AlertTriangle className="w-3 h-3" />
                  {kitchenAlerts.length} da riordinare
                </span>
              )}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-mist-500 pointer-events-none" />
              <Input
                type="text"
                placeholder="Cerca in dispensa..."
                value={consumeSearch}
                onChange={(e) => setConsumeSearch(e.target.value)}
                className="!pl-9"
              />
              {consumeSearch && (
                <button
                  onClick={() => setConsumeSearch('')}
                  aria-label="Azzera ricerca"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-mist-500 hover:text-mist-100 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {consumeList.length === 0 ? (
            <EmptyState
              icon={<UtensilsCrossed className="w-6 h-6" />}
              title="Dispensa vuota."
              description="Aggiungi i prodotti della cucina dalla schermata Magazzino → Magazzino Cucina."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {consumeList.map((item) => {
                const status = getStockStatus(item);
                return (
                  <div
                    key={item.id}
                    className={`surface border-l-4 p-3.5 flex flex-col gap-2.5 ${
                      status.status === 'esaurito'
                        ? 'border-l-rose-400'
                        : status.status === 'quasi_finito'
                        ? 'border-l-amber-400'
                        : 'border-l-mint-600/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm text-mist-100 truncate">
                          {item.name}
                        </h3>
                        <div className="mt-0.5 text-[11px] text-mist-500 truncate">
                          {DEST_LABEL.cucina} · {item.supplier || 'Produzione interna'}
                        </div>
                      </div>
                      <Badge tone={status.tone} className="shrink-0">
                        {status.label}
                      </Badge>
                    </div>

                    <div className="flex items-end justify-between gap-3 rounded-xl bg-ink-900 border border-ink-700 px-3 py-2">
                      <div>
                        <div className="section-title">Giacenza</div>
                        <div className="mt-0.5 flex items-baseline gap-1">
                          <span className="text-lg font-bold tnum text-mist-100">
                            {item.currentQuantity}
                          </span>
                          <span className="text-xs text-mist-500">{item.unit}</span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="section-title">Minimo</div>
                        <div className="mt-0.5 text-xs font-bold tnum text-amber-400">
                          {item.minThreshold} {item.unit}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-mist-500">
                        Consumo rapido
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Btn
                          variant="soft"
                          size="sm"
                          onClick={() =>
                            adjustQuantity(item.id, -1, 'Consumo cucina')
                          }
                          className="!px-2.5 hover:!text-rose-400"
                          aria-label="Consumo 1"
                        >
                          <Minus className="w-3.5 h-3.5" />
                          1
                        </Btn>
                        <Btn
                          variant="soft"
                          size="sm"
                          onClick={() =>
                            adjustQuantity(item.id, -5, 'Consumo cucina')
                          }
                          className="!px-2.5 hover:!text-rose-400"
                          aria-label="Consumo 5"
                        >
                          <Minus className="w-3.5 h-3.5" />
                          5
                        </Btn>
                        <Btn
                          variant="soft"
                          size="sm"
                          onClick={() =>
                            adjustQuantity(item.id, 5, 'Rifornimento cucina')
                          }
                          className="!px-2.5 hover:!text-mint-400"
                          aria-label="Rifornimento 5"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          5
                        </Btn>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <p className="text-center text-[11px] text-mist-500">
          Carichi, fornitori e lista ordini:{' '}
          <span className="text-mist-300 font-semibold">Magazzino</span>
          <ChevronRight className="w-3 h-3 inline" />
          scheda del magazzino scelto.
        </p>
      </div>
    </div>
  );
};
