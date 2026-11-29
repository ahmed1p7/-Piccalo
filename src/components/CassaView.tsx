/**
 * 💶 Cassa — il conto del tavolo (o la vendita al banco).
 *
 * 🧠 MODELO UNICO (1.7.0): il conto È la lista delle voci.
 *    Non esiste più "importo manuale" + "voci" che vanno in disaccordo:
 *    ogni riga (prodotto, consumo libero, sconto) fa parte del conto.
 *    Questo rende possibile dividere il conto "per articolo".
 *
 *    • Tavolo selezionato → le voci sono salvate sul tavolo (sincronizzate)
 *    • Vendita rapida     → le voci restano in memoria fino alla chiusura
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import {
  CheckCircle2,
  CreditCard,
  Grid,
  Minus,
  Percent,
  Plus,
  Printer,
  Receipt as ReceiptIcon,
  Search,
  Trash2,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { OrderItem, Receipt, RestaurantTable } from '../types';
import { ReceiptPrintModal } from './ReceiptPrintModal';
import { PaymentModal } from './PaymentModal';
import { Amount, Badge, Btn, Card, Field, Input, euro } from './ui';

const MANUAL_LABEL = 'Consumo libero';

const makeManualLine = (amount: number): OrderItem => ({
  id: `ord_manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  name: MANUAL_LABEL,
  price: Math.max(0, Number(amount.toFixed(2))),
  quantity: 1,
  destination: 'cassa',
  status: 'servito',
  addedAt: new Date().toLocaleTimeString('it-IT', {
    hour: '2-digit',
    minute: '2-digit',
  }),
});

const isManualLine = (i: OrderItem) => i.name === MANUAL_LABEL;

const sumLines = (lines: OrderItem[]) =>
  Number(
    lines
      .reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.quantity) || 0), 0)
      .toFixed(2)
  );

/** 🏷️ riga di sconto: entra nel conto come le altre (prezzo negativo) */
const makeDiscountLine = (subtotal: number, percent: number): OrderItem => ({
  id: 'discount_line',
  name: `Sconto ${percent}%`,
  price: -Math.abs(
    Number(((subtotal * percent) / 100).toFixed(2))
  ),
  quantity: 1,
  destination: 'cassa',
  status: 'servito',
  isDiscount: true,
  addedAt: new Date().toLocaleTimeString('it-IT', {
    hour: '2-digit',
    minute: '2-digit',
  }),
});

export const CassaView: React.FC = () => {
  const {
    tables,
    selectedTableForCheckout,
    setSelectedTableForCheckout,
    inventory,
    setTableOrderItems,
  } = useApp();

  const [selectedTable, setSelectedTable] = useState<RestaurantTable | null>(
    selectedTableForCheckout || null
  );
  const [quickLines, setQuickLines] = useState<OrderItem[]>([]);
  const [manualAmount, setManualAmount] = useState<string>('');
  const [coversCount, setCoversCount] = useState<number>(2);
  const [discountPercent, setDiscountPercent] = useState<number>(0);
  const [search, setSearch] = useState('');

  const [lastReceipt, setLastReceipt] = useState<Receipt | null>(null);
  const [showSuccessToast, setShowSuccessToast] = useState(false);
  const [showPrint, setShowPrint] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);

  // ── Sincronizzazione con il tavolo scelto ────────────────────────────────
  useEffect(() => {
    if (selectedTableForCheckout) {
      setSelectedTable(selectedTableForCheckout);
      setCoversCount(selectedTableForCheckout.coversCount || 2);
    }
  }, [selectedTableForCheckout]);

  const liveTable = useMemo(
    () => tables.find((t) => t.id === selectedTable?.id) ?? null,
    [tables, selectedTable]
  );

  const tableLines = useMemo(
    () => (liveTable?.currentOrderItems as OrderItem[]) || [],
    [liveTable]
  );

  /** importo "manuale" dei tavoli vecchi (nessuna voce registrata) */
  const legacyAmount =
    liveTable && tableLines.length === 0 ? Number(liveTable.billAmount) || 0 : 0;

  const lines = selectedTable ? tableLines : quickLines;

  const rawTotal = useMemo(() => {
    if (selectedTable) {
      return tableLines.length > 0 ? sumLines(tableLines) : legacyAmount;
    }
    return sumLines(quickLines);
  }, [selectedTable, tableLines, legacyAmount, quickLines]);

  /** subtotale (senza la riga di sconto) */
  const subtotal = useMemo(() => {
    if (selectedTable) {
      return tableLines.length > 0
        ? sumLines(tableLines.filter((l) => !l.isDiscount))
        : legacyAmount;
    }
    return sumLines(quickLines.filter((l) => !l.isDiscount));
  }, [selectedTable, tableLines, legacyAmount, quickLines]);

  /** sconto applicato (valore negativo) */
  const discountAmount = useMemo(() => {
    const list = selectedTable ? tableLines : quickLines;
    return sumLines(list.filter((l) => l.isDiscount));
  }, [selectedTable, tableLines, quickLines]);

  /** il totale da incassare: il conto è già completo (sconto compreso) */
  const finalTotal = rawTotal;

  // ── Prodotti rapidi dal magazzino ────────────────────────────────────────
  const quickProducts = useMemo(() => {
    const list = inventory.filter(
      (item) => item.type === 'prodotto' && (item.sellPrice || 0) > 0
    );
    const q = search.trim().toLowerCase();
    const filtered = q
      ? list.filter((i) => i.name.toLowerCase().includes(q))
      : list;
    return [...filtered].sort((a, b) => a.name.localeCompare(b.name));
  }, [inventory, search]);

  const activeTables = useMemo(
    () =>
      tables.filter(
        (t) =>
          t.status === 'occupato' ||
          t.status === 'in_conto' ||
          (typeof t.billAmount === 'number' && t.billAmount > 0)
      ),
    [tables]
  );

  // ── Modifica delle voci ──────────────────────────────────────────────────
  /**
   * Salva le voci ricalcolando SEMPRE la riga di sconto: il conto resta
   * coerente (il totale = somma delle voci) e la finestra di pagamento
   * incassa esattamente quello che il cameriere vede.
   */
  const commitLines = (next: OrderItem[], pct: number = discountPercent) => {
    const withoutDiscount = next.filter((l) => !l.isDiscount);
    const subtotal = sumLines(withoutDiscount);
    const final =
      pct > 0
        ? [...withoutDiscount, makeDiscountLine(subtotal, pct)]
        : withoutDiscount;
    if (selectedTable) {
      setTableOrderItems(selectedTable.id, final);
    } else {
      setQuickLines(final);
    }
  };

  /** applica (o toglie) lo sconto: diventa una riga del conto */
  const applyDiscount = (pct: number) => {
    setDiscountPercent(pct);
    const base = baseLines().filter((l) => !l.isDiscount);
    commitLines(base, pct);
  };

  /** base su cui aggiungere: per i tavoli vecchi trasforma l'importo in voce */
  const baseLines = (): OrderItem[] => {
    if (!selectedTable) return quickLines;
    if (tableLines.length > 0) return tableLines;
    if (legacyAmount > 0) return [makeManualLine(legacyAmount)];
    return [];
  };

  const addProduct = (product: (typeof quickProducts)[0]) => {
    const price = Number(product.sellPrice) || 0;
    const base = baseLines();
    const existing = base.find((i) => i.productId === product.id);
    const next = existing
      ? base.map((i) =>
          i.productId === product.id ? { ...i, quantity: i.quantity + 1 } : i
        )
      : [
          ...base,
          {
            id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            productId: product.id,
            name: product.name,
            price,
            quantity: 1,
            destination: product.depot === 'cucina' ? 'cucina' : 'bar',
            status: product.depot === 'cucina' ? 'ordinato' : 'servito',
            addedAt: new Date().toLocaleTimeString('it-IT', {
              hour: '2-digit',
              minute: '2-digit',
            }),
          } as OrderItem,
        ];
    commitLines(next);
  };

  const changeQty = (itemId: string, delta: number) => {
    const base = baseLines();
    const next = base
      .map((i) =>
        i.id === itemId ? { ...i, quantity: i.quantity + delta } : i
      )
      .filter((i) => i.quantity > 0);
    commitLines(next);
  };

  const removeLine = (itemId: string) => {
    commitLines(baseLines().filter((i) => i.id !== itemId));
  };

  /** aggiunge (o aumenta) una voce "Consumo libero" */
  const addManualAmount = (value: number) => {
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0) return;
    const base = baseLines();
    const lastManual = [...base].reverse().find(isManualLine);
    const next = lastManual
      ? base.map((i) =>
          i.id === lastManual.id ? { ...i, price: i.price + amount } : i
        )
      : [...base, makeManualLine(amount)];
    commitLines(next);
    setManualAmount('');
  };

  const selectTable = (tbl: RestaurantTable) => {
    setSelectedTable(tbl);
    setSelectedTableForCheckout(tbl);
    setCoversCount(tbl.coversCount || 2);
    setQuickLines([]);
  };

  const quickSale = () => {
    setSelectedTable(null);
    setSelectedTableForCheckout(null);
    setQuickLines([]);
    setManualAmount('');
  };

  const canPay = finalTotal > 0;

  return (
    <div className="min-h-screen bg-ink-950 text-mist-100 animate-fadeIn">
      <div className="mx-auto max-w-7xl px-3 sm:px-6 py-4 sm:py-5 space-y-4 sm:space-y-5">
        {/* Toast di conferma */}
        {showSuccessToast && lastReceipt && (
          <div className="fixed top-20 inset-x-3 sm:inset-x-auto sm:right-4 z-50 flex items-center gap-3 rounded-2xl border border-mint-400/40 bg-ink-850 px-4 py-3 shadow-2xl animate-slideUp">
            <CheckCircle2 className="w-6 h-6 shrink-0 text-mint-400" />
            <div className="min-w-0">
              <div className="text-sm font-bold text-mist-100">Conto chiuso</div>
              <div className="text-xs text-mist-500">
                {lastReceipt.receiptNumber} · {euro(lastReceipt.totalAmount)} €
              </div>
            </div>
            <Btn
              variant="soft"
              size="sm"
              onClick={() => setShowSuccessToast(false)}
              className="ml-auto shrink-0"
            >
              OK
            </Btn>
          </div>
        )}

        {/* ── Intestazione + selezione tavolo ── */}
        <Card className="p-4 space-y-3">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brand-500/25 bg-brand-500/15 text-brand-300">
                <ReceiptIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-lg font-bold tracking-tight text-mist-100">Cassa</h2>
                <p className="text-xs text-mist-500">
                  {selectedTable ? (
                    <span className="text-amber-400 font-semibold">
                      Conto {selectedTable.name}
                    </span>
                  ) : (
                    'Vendita rapida al banco'
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none max-w-full pb-1">
              <Btn
                variant={!selectedTable ? 'primary' : 'soft'}
                size="sm"
                onClick={quickSale}
                className="shrink-0 whitespace-nowrap"
              >
                <Zap className="w-3.5 h-3.5" />
                Banco
              </Btn>
              {activeTables.map((tbl) => (
                <Btn
                  key={tbl.id}
                  variant={selectedTable?.id === tbl.id ? 'primary' : 'soft'}
                  size="sm"
                  onClick={() => selectTable(tbl)}
                  className="shrink-0 whitespace-nowrap"
                >
                  <Grid className="w-3 h-3" />
                  <span>{tbl.name}</span>
                  <span className="text-[10px] font-bold opacity-80 tnum">
                    ({euro(tbl.billAmount || 0)} €)
                  </span>
                </Btn>
              ))}
            </div>
          </div>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
          {/* ── Colonna sinistra: il conto ── */}
          <div className="lg:col-span-5 space-y-4">
            <Card className="p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-ink-700">
                <div className="flex items-center gap-2">
                  <ReceiptIcon className="w-4 h-4 text-brand-300" />
                  <h3 className="text-sm font-bold text-mist-100">Voci del conto</h3>
                </div>
                {selectedTable ? (
                  <Badge tone="brand">{selectedTable.name}</Badge>
                ) : (
                  <Badge tone="amber">Banco</Badge>
                )}
              </div>

              {/* Totale grande */}
              <div className="rounded-2xl border border-ink-700 bg-ink-900 p-4 text-center">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">
                  Totale conto
                </div>
                <div className="mt-1">
                  <Amount value={rawTotal} size="xl" tone="amber" />
                </div>
                <div className="mt-1 text-[11px] text-mist-500">
                  {lines.length === 0
                    ? 'Nessuna voce: aggiungi prodotti o un importo libero'
                    : `${lines.length} ${lines.length === 1 ? 'voce' : 'voci'}`}
                </div>
              </div>

              {/* Lista voci */}
              {lines.length > 0 ? (
                <div className="space-y-1.5 max-h-[280px] overflow-y-auto scrollbar-thin pr-1">
                  {lines.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center gap-2 rounded-xl border border-ink-700 bg-ink-850 px-2.5 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-mist-100 truncate">
                          {item.name}
                        </div>
                        <div className="text-[10px] text-mist-500 tnum">
                          {euro(item.price)} € × {item.quantity} ={' '}
                          <span className="text-mist-300">
                            {euro(item.price * item.quantity)} €
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => changeQty(item.id, -1)}
                          className="h-7 w-7 rounded-lg bg-ink-800 border border-ink-600 text-mist-300 hover:text-mist-100"
                          aria-label="Meno uno"
                        >
                          <Minus className="w-3.5 h-3.5 mx-auto" />
                        </button>
                        <button
                          type="button"
                          onClick={() => changeQty(item.id, 1)}
                          className="h-7 w-7 rounded-lg bg-ink-800 border border-ink-600 text-mist-300 hover:text-mist-100"
                          aria-label="Piu uno"
                        >
                          <Plus className="w-3.5 h-3.5 mx-auto" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeLine(item.id)}
                          className="h-7 w-7 rounded-lg bg-rose-600/20 border border-rose-400/30 text-rose-400 hover:bg-rose-600/40"
                          aria-label="Rimuovi"
                        >
                          <Trash2 className="w-3.5 h-3.5 mx-auto" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {/* Importo libero */}
              <Field label="Aggiungi importo libero (€)">
                <div className="flex gap-2">
                  <Input
                    type="number"
                    step="0.50"
                    min="0"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={manualAmount}
                    onChange={(e) => setManualAmount(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') addManualAmount(parseFloat(manualAmount));
                    }}
                    className="!py-2.5 tnum"
                  />
                  <Btn
                    variant="soft"
                    onClick={() => addManualAmount(parseFloat(manualAmount))}
                    className="shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    Aggiungi
                  </Btn>
                </div>
              </Field>

              {/* Aggiunte rapide */}
              <div className="space-y-1.5">
                <span className="section-title">Aggiunte rapide</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {[5, 10, 20, 50].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => addManualAmount(val)}
                      className="w-full rounded-lg border border-ink-600 bg-ink-800 px-2 py-2 text-xs font-bold tnum text-mist-300 transition hover:border-brand-500/40 hover:text-brand-300 active:scale-95"
                    >
                      +{val} €
                    </button>
                  ))}
                </div>
              </div>

              {/* Sconto + coperti */}
              <div className="grid grid-cols-2 gap-3 pt-3 border-t border-ink-700">
                <div>
                  <span className="label mb-1 flex items-center gap-1">
                    <Percent className="w-3 h-3" /> Sconto %
                  </span>
                  <div className="flex gap-1 mt-1">
                    {[0, 5, 10, 15].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => applyDiscount(pct)}
                        className={`flex-1 rounded-lg px-1 py-1.5 text-xs font-bold transition-colors ${
                          discountPercent === pct
                            ? 'bg-amber-600 text-ink-950'
                            : 'bg-ink-800 text-mist-300 hover:bg-ink-700 border border-ink-600'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="label mb-1 flex items-center gap-1">
                    <Users className="w-3 h-3" /> Coperti
                  </span>
                  <div className="flex items-center gap-1 mt-1">
                    <button
                      type="button"
                      onClick={() => setCoversCount((c) => Math.max(1, c - 1))}
                      className="btn-soft btn-sm !px-2"
                      aria-label="Meno coperti"
                    >
                      -
                    </button>
                    <span className="flex-1 text-center text-xs font-bold tnum text-mist-100">
                      {coversCount}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCoversCount((c) => c + 1)}
                      className="btn-soft btn-sm !px-2"
                      aria-label="Più coperti"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              {/* Totale finale */}
              <div className="rounded-2xl border border-ink-700 bg-ink-900 p-3.5 space-y-1 text-xs">
                <div className="flex justify-between text-mist-500">
                  <span>Subtotale:</span>
                  <span className="tnum text-mist-300">{euro(subtotal)} €</span>
                </div>
                {discountAmount !== 0 && (
                  <div className="flex justify-between text-rose-400">
                    <span>Sconto {discountPercent}%:</span>
                    <span className="tnum">{euro(discountAmount)} €</span>
                  </div>
                )}
                <div className="flex flex-wrap justify-between items-center gap-2 border-t border-ink-700 pt-1.5 text-base font-bold text-mist-100">
                  <span>DA INCASSARE:</span>
                  <Amount value={finalTotal} size="lg" tone="amber" />
                </div>
              </div>
            </Card>
          </div>

          {/* ── Colonna destra: catalogo + incasso ── */}
          <div className="lg:col-span-7 space-y-4">
            <Card className="p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Grid className="w-4 h-4 text-brand-300" />
                  <h3 className="text-sm font-bold text-mist-100">
                    Prodotti del magazzino
                  </h3>
                </div>
                <span className="text-[11px] text-mist-500">
                  1 tap = aggiungi al conto
                </span>
              </div>

              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-mist-500 pointer-events-none" />
                <Input
                  type="text"
                  placeholder="Cerca un prodotto..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="!pl-9"
                />
                {search && (
                  <button
                    onClick={() => setSearch('')}
                    aria-label="Azzera ricerca"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-mist-500 hover:text-mist-100 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {quickProducts.length === 0 ? (
                <p className="py-8 text-center text-xs text-mist-500">
                  Nessun prodotto con prezzo di vendita. Aggiungine uno da
                  Magazzino (prodotto + prezzo di vendita).
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-72 overflow-y-auto scrollbar-thin pr-1">
                  {quickProducts.map((product) => (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => addProduct(product)}
                      className="w-full rounded-xl border border-ink-700 bg-ink-850 px-2.5 py-2 text-left transition hover:border-brand-500/40 hover:bg-ink-800 active:scale-[0.98]"
                    >
                      <div className="text-[11px] font-bold text-mist-100 truncate">
                        {product.name}
                      </div>
                      <div className="text-[11px] font-mono font-bold tnum text-brand-300">
                        {euro(product.sellPrice || 0)} €
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </Card>

            {/* Incasso */}
            <Card className="p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-mint-400" />
                  <h3 className="text-sm font-bold text-mist-100">Incasso</h3>
                </div>
                <span className="text-[11px] text-mist-500">
                  {canPay
                    ? 'Contanti, carta o divisione del conto'
                    : 'Aggiungi almeno una voce al conto'}
                </span>
              </div>

              <Btn
                variant="primary"
                size="lg"
                full
                disabled={!canPay}
                onClick={() => setShowPaymentModal(true)}
                className="!py-4 !text-base"
              >
                <CreditCard className="w-5 h-5" />
                Incassa {euro(finalTotal)} €
              </Btn>

              {lastReceipt && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-ink-700 bg-ink-900 px-3 py-2">
                  <span className="text-xs text-mist-400">
                    Ultimo scontrino:{' '}
                    <span className="font-mono text-mist-100">
                      {lastReceipt.receiptNumber}
                    </span>
                  </span>
                  <div className="flex items-center gap-1">
                    <Btn
                      variant="soft"
                      size="sm"
                      onClick={() => setShowPrint(true)}
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Stampa Ultimo
                    </Btn>
                    <Btn
                      variant="ghost"
                      size="sm"
                      onClick={() => setLastReceipt(null)}
                      className="!px-2"
                      aria-label="Chiudi"
                    >
                      <X className="w-3.5 h-3.5" />
                    </Btn>
                  </div>
                </div>
              )}
            </Card>
          </div>
        </div>
      </div>

      {/* ── Pagamento ── */}
      {showPaymentModal && (
        <PaymentModal
          open={showPaymentModal}
          onClose={() => setShowPaymentModal(false)}
          table={selectedTable ? liveTable : null}
          quickAmount={finalTotal}
          quickItems={quickLines}
          coversCount={coversCount}
          discountPercent={discountPercent}
          onCompleted={(receipt) => {
            if (receipt) {
              setLastReceipt(receipt);
              setShowSuccessToast(true);
            }
            setShowPaymentModal(false);
            if (selectedTable) {
              setSelectedTable(null);
              setSelectedTableForCheckout(null);
            }
            setQuickLines([]);
          }}
        />
      )}

      {lastReceipt && showPrint && (
        <ReceiptPrintModal
          receipt={lastReceipt}
          onClose={() => setShowPrint(false)}
        />
      )}
    </div>
  );
};
