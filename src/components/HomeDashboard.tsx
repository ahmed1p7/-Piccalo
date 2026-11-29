/**
 * 🏠 Home — pannello operativo.
 *
 * Obiettivo 1.7.0: MENO passaggi, MENO confusione.
 *   • 4 azioni principali grandi e leggibili (Tavoli · Cassa · Magazzino · Cucina)
 *   • KPI compatti in una riga
 *   • 1 solo banner di allerta (il magazzino)
 *   • tavoli aperti + ultimi scontrini (le due cose che servono ogni minuto)
 *   • niente FAB duplicati, niente schermate aperte inutili
 */

import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import {
  AlertTriangle,
  ArrowRight,
  ChefHat,
  CreditCard,
  Grid,
  Package,
  Printer,
  Receipt as ReceiptIcon,
  Zap,
} from 'lucide-react';
import { Receipt } from '../types';
import { ReceiptPrintModal } from './ReceiptPrintModal';
import { Amount, Card } from './ui';

export const HomeDashboard: React.FC = () => {
  const {
    currentUser,
    setActiveView,
    setSelectedTableForCheckout,
    receipts,
    lowStockItems,
    criticalStockItems,
    tables,
    inventory,
  } = useApp();

  const [receiptToPrint, setReceiptToPrint] = useState<Receipt | null>(null);

  if (!currentUser) return null;
  const permissions = currentUser.permissions;

  // ── Numeri di oggi ───────────────────────────────────────────────────────
  const todayStr = new Date().toISOString().substring(0, 10);
  const todayReceipts = receipts.filter((r) => r.date.startsWith(todayStr));
  const totalRevenueToday = todayReceipts.reduce((s, r) => s + r.totalAmount, 0);
  const totalCashToday = todayReceipts.reduce((s, r) => s + r.cashAmount, 0);
  const totalCardToday = todayReceipts.reduce((s, r) => s + r.cardAmount, 0);

  const activeTables = tables.filter(
    (t) =>
      t.status === 'occupato' ||
      t.status === 'in_conto' ||
      (typeof t.billAmount === 'number' && t.billAmount > 0)
  );
  const totalTablesAmount = activeTables.reduce((s, t) => s + (t.billAmount || 0), 0);

  const stockAlerts = criticalStockItems.length + lowStockItems.length;

  const openTable = (tableId: string) => {
    const tbl = tables.find((t) => t.id === tableId);
    if (!tbl) return;
    setSelectedTableForCheckout(tbl);
    setActiveView('cassa');
  };

  // ── Azioni principali (4 + vendita rapida) ───────────────────────────────
  const actions = [
    {
      key: 'tavoli',
      label: 'Tavoli',
      hint: `${activeTables.length} attivi`,
      icon: Grid,
      tone: 'brand',
      show: permissions.canAccessTavoli,
      onClick: () => setActiveView('tavoli'),
    },
    {
      key: 'cassa',
      label: 'Cassa',
      hint: 'Incassa · dividi il conto',
      icon: CreditCard,
      tone: 'mint',
      show: permissions.canAccessCassa,
      onClick: () => setActiveView('cassa'),
    },
    {
      key: 'magazzino',
      label: 'Magazzino',
      hint: `${inventory.length} articoli · 2 magazzini`,
      icon: Package,
      tone: 'amber',
      show: permissions.canAccessMagazzino,
      onClick: () => setActiveView('magazzino'),
    },
    {
      key: 'cucina',
      label: 'Cucina',
      hint: 'Ordini e dispensa',
      icon: ChefHat,
      tone: 'violet',
      show: permissions.canAccessCucina,
      onClick: () => setActiveView('cucina'),
    },
  ].filter((a) => a.show);

  const toneClasses: Record<string, { bg: string; border: string; text: string }> = {
    brand: {
      bg: 'bg-brand-500/10',
      border: 'border-brand-500/25',
      text: 'text-brand-300',
    },
    mint: {
      bg: 'bg-mint-600/12',
      border: 'border-mint-400/25',
      text: 'text-mint-400',
    },
    amber: {
      bg: 'bg-amber-600/12',
      border: 'border-amber-400/25',
      text: 'text-amber-400',
    },
    violet: {
      bg: 'bg-violet-400/12',
      border: 'border-violet-400/25',
      text: 'text-violet-400',
    },
  };

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-5 space-y-4 sm:space-y-5 animate-fadeIn">
      {/* ── Intestazione + azioni rapide ── */}
      <Card className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] text-mist-500 font-medium">
              {new Date().toLocaleDateString('it-IT', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-mist-100 tracking-tight mt-0.5">
              Bentornato, {currentUser.displayName}
            </h1>
          </div>

          {permissions.canAccessCassa && (
            <button
              onClick={() => {
                setSelectedTableForCheckout(null);
                setActiveView('cassa');
              }}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-400 text-ink-950 text-xs font-bold transition-all active:scale-95 shadow-sm shadow-brand-500/20"
            >
              <Zap className="w-4 h-4" />
              Vendita rapida
            </button>
          )}
        </div>

        {/* KPI compatti */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="rounded-xl border border-ink-700 bg-ink-900/60 px-3 py-2.5">
            <div className="text-[10px] font-medium text-mist-500">Incasso oggi</div>
            <div className="mt-0.5">
              <Amount value={totalRevenueToday} size="lg" tone="mint" />
            </div>
            <div className="text-[10px] text-mist-500 mt-0.5 font-mono">
              {todayReceipts.length} scontrini
            </div>
          </div>

          <div className="rounded-xl border border-ink-700 bg-ink-900/60 px-3 py-2.5">
            <div className="text-[10px] font-medium text-mist-500">Contanti</div>
            <div className="mt-0.5">
              <Amount value={totalCashToday} size="lg" />
            </div>
            <div className="text-[10px] text-mist-500 mt-0.5 font-mono">
              {totalRevenueToday > 0
                ? `${Math.round((totalCashToday / totalRevenueToday) * 100)}% del totale`
                : '—'}
            </div>
          </div>

          <div className="rounded-xl border border-ink-700 bg-ink-900/60 px-3 py-2.5">
            <div className="text-[10px] font-medium text-mist-500">Carta / POS</div>
            <div className="mt-0.5">
              <Amount value={totalCardToday} size="lg" />
            </div>
            <div className="text-[10px] text-mist-500 mt-0.5 font-mono">
              {totalRevenueToday > 0
                ? `${Math.round((totalCardToday / totalRevenueToday) * 100)}% del totale`
                : '—'}
            </div>
          </div>

          <div className="rounded-xl border border-ink-700 bg-ink-900/60 px-3 py-2.5">
            <div className="text-[10px] font-medium text-mist-500">Aperto ai tavoli</div>
            <div className="mt-0.5">
              <Amount value={totalTablesAmount} size="lg" tone="amber" />
            </div>
            <div className="text-[10px] text-mist-500 mt-0.5 font-mono">
              su {activeTables.length} tavoli attivi
            </div>
          </div>
        </div>
      </Card>

      {/* ── Azioni principali ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {actions.map((a) => {
          const tone = toneClasses[a.tone];
          const Icon = a.icon;
          return (
            <button
              key={a.key}
              onClick={a.onClick}
              className="group flex items-center gap-3 rounded-2xl border border-ink-800 bg-ink-850 hover:border-ink-700 transition-all active:scale-[0.99] px-3.5 py-3.5 text-left"
            >
              <div
                className={`h-10 w-10 shrink-0 rounded-xl border ${tone.bg} ${tone.border} flex items-center justify-center ${tone.text}`}
              >
                <Icon className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-mist-100 group-hover:text-brand-300 transition-colors truncate">
                  {a.label}
                </div>
                <div className="text-[11px] text-mist-500 truncate">{a.hint}</div>
              </div>
              <ArrowRight className="w-4 h-4 text-mist-500 group-hover:text-brand-300 group-hover:translate-x-0.5 transition-all shrink-0" />
            </button>
          );
        })}
      </div>

      {/* ── Banner allerte magazzino ── */}
      {stockAlerts > 0 && permissions.canAccessMagazzino && (
        <button
          onClick={() => setActiveView('magazzino')}
          className="w-full flex items-center justify-between gap-3 p-3.5 rounded-xl bg-amber-600/10 border border-amber-400/30 text-left hover:bg-amber-600/15 transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-400/15 flex items-center justify-center text-amber-400 shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-amber-400">
                {criticalStockItems.length > 0 && (
                  <span>{criticalStockItems.length} esauriti · </span>
                )}
                {lowStockItems.length > 0 && <span>{lowStockItems.length} in esaurimento</span>}
              </div>
              <div className="text-[11px] text-mist-500 truncate">
                {[...criticalStockItems, ...lowStockItems]
                  .map((i) => i.name)
                  .slice(0, 5)
                  .join(', ')}
                {stockAlerts > 5 ? '…' : ''}
              </div>
            </div>
          </div>
          <span className="flex items-center gap-1 text-xs font-semibold text-amber-400 shrink-0">
            Magazzino <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </button>
      )}

      {/* ── Tavoli aperti + ultimi scontrini ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between pb-2.5 border-b border-ink-800/80">
            <div className="flex items-center gap-2">
              <Grid className="w-4 h-4 text-brand-300" />
              <h2 className="text-sm font-bold text-mist-100">Conti aperti</h2>
            </div>
            <button
              onClick={() => setActiveView('tavoli')}
              className="text-xs font-semibold text-brand-300 hover:text-brand-400 flex items-center gap-1"
            >
              Tutti <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          {activeTables.length === 0 ? (
            <div className="text-center py-8 space-y-2">
              <div className="w-10 h-10 mx-auto rounded-xl bg-ink-900 flex items-center justify-center text-mist-500">
                <Grid className="w-5 h-5" />
              </div>
              <p className="text-xs text-mist-500">Nessun tavolo con conto aperto</p>
              <button
                onClick={() => setActiveView('tavoli')}
                className="text-xs font-semibold text-brand-300 hover:underline inline-block"
              >
                Apri i tavoli
              </button>
            </div>
          ) : (
            <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
              {activeTables.map((tbl) => {
                const amt = typeof tbl.billAmount === 'number' ? tbl.billAmount : 0;
                const paid = (tbl.payments || []).reduce((s, p) => s + p.amount, 0);
                const left = Math.max(0, amt - paid);
                return (
                  <div
                    key={tbl.id}
                    className="p-3 rounded-xl bg-ink-900/70 border border-ink-800/80 flex items-center justify-between gap-2 hover:border-ink-700 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-mist-100 truncate">
                          {tbl.name}
                        </span>
                        <span className="text-[10px] font-mono text-mist-500 shrink-0">
                          {tbl.coversCount || tbl.seats} cop.
                        </span>
                      </div>
                      {tbl.notes && (
                        <div className="text-[11px] text-mist-500 truncate max-w-[220px]">
                          {tbl.notes}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="text-right">
                        <div className="text-sm font-bold font-mono text-amber-400">
                          {amt.toFixed(2)} €
                        </div>
                        {paid > 0 && (
                          <div className="text-[10px] text-mist-500 font-mono">
                            {left.toFixed(2)} € da incassare
                          </div>
                        )}
                      </div>

                      <button
                        onClick={() => openTable(tbl.id)}
                        className="py-1.5 px-3 rounded-lg bg-mint-600/20 hover:bg-mint-600/30 text-mint-400 border border-mint-400/30 text-xs font-semibold transition-colors"
                      >
                        Incassa
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between pb-2.5 border-b border-ink-800/80">
            <div className="flex items-center gap-2">
              <ReceiptIcon className="w-4 h-4 text-mint-400" />
              <h2 className="text-sm font-bold text-mist-100">Ultimi scontrini</h2>
            </div>
            <button
              onClick={() => setActiveView('report')}
              className="text-xs font-semibold text-mint-400 hover:text-mint-300 flex items-center gap-1"
            >
              Report <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          {receipts.length === 0 ? (
            <div className="text-center py-8 space-y-2">
              <div className="w-10 h-10 mx-auto rounded-xl bg-ink-900 flex items-center justify-center text-mist-500">
                <ReceiptIcon className="w-5 h-5" />
              </div>
              <p className="text-xs text-mist-500">Nessuno scontrino emesso finora</p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
              {[...receipts]
                .sort(
                  (a, b) =>
                    new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()
                )
                .slice(0, 6)
                .map((r) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-xl bg-ink-900/70 border border-ink-800/80 flex items-center justify-between gap-2 hover:border-ink-700 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-mist-100">
                          {r.receiptNumber}
                        </span>
                        <span className="text-[10px] text-mist-500 truncate">
                          {r.tableName || 'Banco'}
                        </span>
                      </div>
                      <div className="text-[11px] text-mist-500 flex items-center gap-2 mt-0.5">
                        <span>
                          {new Date(r.date).toLocaleTimeString('it-IT', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <span>•</span>
                        <span className="capitalize">{r.paymentMethod}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-mono text-sm font-bold text-mint-400">
                        {r.totalAmount.toFixed(2)} €
                      </span>
                      <button
                        onClick={() => setReceiptToPrint(r)}
                        title="Stampa / Visualizza scontrino"
                        className="p-1.5 rounded-lg text-mist-500 hover:text-mist-100 hover:bg-ink-800 transition-colors"
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </Card>
      </div>

      {/* Stampa scontrino */}
      {receiptToPrint && (
        <ReceiptPrintModal
          receipt={receiptToPrint}
          onClose={() => setReceiptToPrint(null)}
        />
      )}
    </div>
  );
};
