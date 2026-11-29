/**
 * 💳 Incasso — pagamento singolo, divisione del conto, pagamenti multipli
 *
 * Un unico flusso per tutte le esigenze di cassa:
 *  1) Pagamento singolo   → un cliente, un metodo
 *  2) Dividi il conto     → 👥 Persone / 🧾 Per articolo / 💶 Importo
 *  3) Pagamenti multipli  → più incassi (anche con metodi diversi)
 *                            sullo stesso tavolo, finché il saldo è a zero
 *
 * ⚠️ Questo file possiede lo stato (quote, selezione, assegnazioni, importo)
 *    e il pagamento: la UI della divisione vive in `SplitEditor.tsx`.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Banknote,
  CreditCard,
  ReceiptText,
  Split as SplitIcon,
  TriangleAlert,
  Wallet,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { OrderItem, PaymentSplitRecord, Receipt, RestaurantTable } from '../types';
import { Amount, Badge, Btn, Field, Input, Modal, euro } from './ui';
import { SplitEditor, SplitMode } from './SplitEditor';
import {
  allocatePayment,
  computeChange,
  groupAllocationsByMethod,
  isFullyPaid,
  round2,
  selectedCashTotal,
  splitByItems,
  splitEqualRemainder,
} from '../utils/cassa';

type Mode = 'singolo' | 'diviso';

interface Props {
  open: boolean;
  onClose: () => void;
  table?: RestaurantTable | null;
  /** vendita rapida al banco (nessun tavolo) */
  quickAmount?: number;
  /** voci del conto (vendita rapida) → finiscono sulla ricevuta */
  quickItems?: OrderItem[];
  /** numero di coperti (vendita rapida) */
  coversCount?: number;
  /** sconto applicato in % (solo per la ricevuta) */
  discountPercent?: number;
  onCompleted?: (receipt?: Receipt) => void;
}

/** due array di ID sono equivalenti? */
const sameIds = (a?: string[], b?: string[]): boolean => {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (a.length !== b.length) return false;
  return a.every((x, i) => x === b[i]);
};

export const PaymentModal: React.FC<Props> = ({
  open,
  onClose,
  table,
  quickAmount,
  quickItems,
  coversCount,
  discountPercent,
  onCompleted,
}) => {
  const {
    addTablePayment,
    getTablePaidAmount,
    closeBillAndGenerateReceipt,
    tables,
  } = useApp();

  const isQuick = !table;
  // ⚠️ il prop "table" è una copia: dopo un pagamento il tavolo reale cambia.
  //    Uso sempre la versione più recente dal contesto.
  const liveTable = table
    ? tables.find((t) => t.id === table.id) || table
    : null;
  const total = isQuick
    ? round2(quickAmount || 0)
    : round2(liveTable?.billAmount || 0);
  const alreadyPaid = liveTable ? getTablePaidAmount(liveTable.id) : 0;
  const due = round2(Math.max(0, total - alreadyPaid));

  /** articoli del conto (per la divisione "per articolo") */
  const items = useMemo(
    () => liveTable?.currentOrderItems || [],
    [liveTable?.currentOrderItems]
  );

  const [mode, setMode] = useState<Mode>('singolo');
  const [splitMode, setSplitMode] = useState<SplitMode>('persone');
  const [peopleCount, setPeopleCount] = useState(2);
  const [shares, setShares] = useState<PaymentSplitRecord[]>([]);
  // totale da dividere (modificabile a mano → l'app ridistribuisce)
  const [splitTotal, setSplitTotal] = useState(0);
  // ☑️ persone selezionate (per pagare "per conto di" più persone)
  const [selectedShares, setSelectedShares] = useState<number[]>([]);
  // 🧾 articolo → persona (divisione per articoli)
  const [assigns, setAssigns] = useState<Record<string, number>>({});
  const wasOpen = useRef(false);

  const [method, setMethod] = useState<'contanti' | 'carta'>('contanti');
  const [amount, setAmount] = useState('');
  const [cashGiven, setCashGiven] = useState('');
  const [note, setNote] = useState('');
  const [activeShare, setActiveShare] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  // ── reset SOLO quando il modale si apre ──
  //    (NON quando cambia il saldo: altrimenti la divisione verrebbe
  //     ricalcolata dopo ogni pagamento e le quote già saldate si perderebbero)
  useEffect(() => {
    if (open && !wasOpen.current) {
      setMode('singolo');
      setSplitMode('persone');
      setPeopleCount(2);
      setShares([]);
      setSplitTotal(due);
      setSelectedShares([]);
      setAssigns({});
      setMethod('contanti');
      setAmount(due > 0 ? due.toFixed(2) : '');
      setCashGiven('');
      setNote('');
      setActiveShare(null);
      setError('');
      setInfo('');
    }
    wasOpen.current = open;
  }, [open, due]);

  // ═══════════════════════════════════════════════════════════════════
  // 🧮 Importi delle quote (derivati, mai stati duplicati)
  // ═══════════════════════════════════════════════════════════════════

  /** quota di ciascuna persona, secondo la modalità attiva */
  const shareAmounts = useMemo(() => {
    if (splitMode === 'articoli') {
      return splitByItems(items, assigns, peopleCount);
    }
    return splitEqualRemainder(splitTotal, peopleCount);
  }, [splitMode, items, assigns, peopleCount, splitTotal]);

  /** articoli assegnati a ciascuna persona */
  const assignedIds = useMemo(() => {
    const map: string[][] = Array.from(
      { length: peopleCount },
      () => [] as string[]
    );
    for (const it of items) {
      const who = assigns[it.id];
      if (who !== undefined && who >= 0 && who < peopleCount) {
        map[who].push(it.id);
      }
    }
    return map;
  }, [items, assigns, peopleCount]);

  // ── sincronizza le quote con gli importi calcolati ──
  //    (l-effetto scrive solo se qualcosa è cambiato davvero: nessun
  //     re-render inutile della lista, nemmeno con 100 persone)
  useEffect(() => {
    if (!open) return;
    setShares((prev) => {
      let changed = prev.length !== peopleCount;
      const next: PaymentSplitRecord[] = [];

      for (let i = 0; i < peopleCount; i++) {
        const old = prev[i];
        const base: PaymentSplitRecord = old || {
          id: `split_${i}`,
          personLabel: `Persona ${i + 1}`,
          amountDue: 0,
          amountPaid: 0,
          method: 'contanti',
          changeReturned: 0,
          isPaid: false,
        };

        const amountDue = round2(shareAmounts[i] ?? 0);
        const amountPaid = round2(base.amountPaid || 0);
        const isPaid =
          amountDue > 0 ? amountPaid >= amountDue - 0.009 : amountPaid > 0;
        const ids = splitMode === 'articoli' ? assignedIds[i] : undefined;
        const ratio =
          splitMode === 'articoli'
            ? undefined
            : splitTotal > 0
            ? round2((amountDue / splitTotal) * 100)
            : 0;

        if (
          !old ||
          base.amountDue !== amountDue ||
          base.isPaid !== isPaid ||
          base.ratio !== ratio ||
          !sameIds(base.assignedItems, ids)
        ) {
          changed = true;
        }

        next.push({
          ...base,
          amountDue,
          amountPaid,
          isPaid,
          ratio,
          assignedItems: ids,
        });
      }

      return changed ? next : prev;
    });
  }, [open, peopleCount, shareAmounts, assignedIds, splitMode, splitTotal]);

  // ═══════════════════════════════════════════════════════════════════
  // 🎯 Bersaglio del pagamento
  // ═══════════════════════════════════════════════════════════════════

  const currentShare = activeShare !== null ? shares[activeShare] ?? null : null;

  /** somma delle quote selezionate (pagamento "per conto di" più persone) */
  const selectedSum = round2(
    selectedShares.reduce((acc, i) => {
      const s = shares[i];
      if (!s) return acc;
      return acc + Math.max(0, round2(s.amountDue - s.amountPaid));
    }, 0)
  );
  const selectedCount = selectedShares.filter((i) => !shares[i]?.isPaid).length;
  /** totale in contante delle quote selezionate (per il resto) */
  const selectedCash = selectedCashTotal(shares, selectedShares);

  const isSplitTarget = !!currentShare || selectedShares.length > 0;
  const targetIndexes = currentShare
    ? [activeShare as number]
    : selectedShares.filter((i) => !shares[i]?.isPaid);

  const targetAmount = currentShare
    ? round2(currentShare.amountDue - currentShare.amountPaid)
    : selectedShares.length > 0
    ? round2(selectedSum)
    : due;

  // l'importo scritto nel modulo di pagamento
  const parsedAmount = Number(amount.replace(',', '.'));
  const valueNum = Number.isFinite(parsedAmount) ? round2(parsedAmount) : 0;

  /** anteprima della ripartizione (serve per il contante e per il resto) */
  const previewGroups = isSplitTarget
    ? groupAllocationsByMethod(allocatePayment(shares, targetIndexes, valueNum))
    : [{ method, amount: valueNum, indexes: [] as number[] }];

  /** quanto del pagamento va in contante (il resto è carta) */
  const cashGroup = previewGroups.find((x) => x.method === 'contanti');
  const cashPortion = cashGroup ? round2(cashGroup.amount) : 0;

  /** il modulo mostra il campo "contante ricevuto" solo se serve */
  const cashDue = isSplitTarget ? cashPortion : method === 'contanti' ? valueNum : 0;

  // ── il modulo di pagamento segue il bersaglio ──
  //    (nella modalità "Importo" l'importo è libero: non viene sovrascritto)
  useEffect(() => {
    if (!open) return;
    if (mode === 'diviso' && splitMode === 'importo') return;
    setAmount(targetAmount > 0 ? targetAmount.toFixed(2) : '');
  }, [targetAmount, mode, splitMode, open]);

  // ── entrando nella modalità "Importo" il campo parte dal saldo dovuto ──
  useEffect(() => {
    if (!open) return;
    if (mode === 'diviso' && splitMode === 'importo') {
      setAmount(due > 0 ? due.toFixed(2) : '');
    }
  }, [splitMode, mode, open]);

  const paidShares = shares.filter((s) => s.isPaid).length;
  const allSharesPaid = shares.length > 0 && shares.every((s) => s.isPaid);

  // ═══════════════════════════════════════════════════════════════════
  // 🎛️ Azioni della divisione
  // ═══════════════════════════════════════════════════════════════════

  const handleSplitModeChange = useCallback((m: SplitMode) => {
    setSplitMode(m);
    setActiveShare(null);
    setSelectedShares([]);
    setError('');
    setInfo('');
  }, []);

  const handlePaySelected = useCallback(() => {
    setActiveShare(null);
    setError('');
    setInfo(
      `Puoi incassare per conto di ${selectedCount} ${
        selectedCount === 1 ? 'persona' : 'persone'
      }: totale ${euro(round2(selectedSum))} €.`
    );
  }, [selectedCount, selectedSum]);

  // ═══════════════════════════════════════════════════════════════════
  // 💶 Registrazione di un pagamento
  // ═══════════════════════════════════════════════════════════════════
  const handleRegisterPayment = () => {
    setError('');
    setInfo('');

    const value = valueNum;
    if (!Number.isFinite(value) || value <= 0) {
      setError('Inserisci un importo valido.');
      return;
    }
    if (value - targetAmount > 0.009) {
      setError(`L'importo supera il saldo dovuto (${euro(targetAmount)} €).`);
      return;
    }

    // 💵 contante ricevuto: copre la quota in contante del pagamento
    const given =
      cashDue > 0 ? Number(cashGiven.replace(',', '.') || value) : 0;
    if (cashDue > 0 && given < cashDue - 0.009) {
      setError('Il contante ricevuto è inferiore all\'importo da incassare.');
      return;
    }

    setBusy(true);

    if (isQuick) {
      // 🛒 Vendita rapida al banco: nessun tavolo → si chiude subito lo
      //    scontrino. Deve essere incassato IL CONTO COMPLETO: un importo
      //    parziale non può generare una ricevuta (prima si poteva, e la
      //    ricevuta risultava sbagliata).
      if (value < total - 0.009) {
        setError(
          `Il conto non è coperto: mancano ${euro(round2(total - value))} €.`
        );
        setBusy(false);
        return;
      }

      const quickOrderItems: OrderItem[] =
        quickItems && quickItems.length > 0
          ? quickItems
          : [
              {
                id: `quick_item_${Date.now()}`,
                name: 'Conto Generale / Consumazione',
                price: total,
                quantity: 1,
                destination: 'cassa',
                status: 'servito',
                addedAt: new Date().toLocaleTimeString('it-IT', {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              },
            ];

      const receipt = closeBillAndGenerateReceipt({
        tableName: 'Vendita Rapida Banco',
        coversCount: coversCount || 1,
        items: quickOrderItems,
        totalAmount: total,
        paymentMethod: method,
        cashAmount: method === 'contanti' ? value : 0,
        cardAmount: method === 'carta' ? value : 0,
        changeGiven: method === 'contanti' ? round2(given - value) : 0,
        notes:
          discountPercent && discountPercent > 0
            ? `Sconto ${discountPercent}% · ${note || ''}`.trim()
            : note || undefined,
      });
      setBusy(false);
      onCompleted?.(receipt);
      onClose();
      return;
    }

    // ── tavolo → registra il pagamento sul tavolo (può essere parziale) ──
    //
    // 👥 SUDDIVISIONE DEL PAGAMENTO:
    //   • una quota singola  → un pagamento
    //   • più quote selezionate ("paga per conto di") → il pagamento viene
    //     distribuito sulle quote e, se i metodi sono diversi, si registrano
    //     più pagamenti (uno per metodo) con il resto calcolato sul contante.
    // 👥 È una divisione del conto? (una quota attiva o più persone scelte)
    const allocations = isSplitTarget
      ? allocatePayment(shares, targetIndexes, value)
      : [];

    if (isSplitTarget && !allocations.length) {
      setError('Nessuna quota da incassare.');
      setBusy(false);
      return;
    }

    // raggruppa per metodo di pagamento
    // (nel pagamento unico c'è un solo gruppo, con il metodo scelto)
    const groups = isSplitTarget
      ? groupAllocationsByMethod(allocations)
      : [{ method, amount: value, indexes: [] as number[] }];

    // 💵 Il contante ricevuto copre l'importo richiesto: il resto (se c'è)
    //    viene dato indietro e registrato sul pagamento in contanti.
    const cashGroup = groups.find((g) => g.method === 'contanti');
    const cashTotal = cashGroup ? cashGroup.amount : 0;
    const change = cashDue > 0 ? computeChange(given, value) : 0;
    // il contante registrato = la quota contante + il resto restituito
    const cashRecorded = isSplitTarget
      ? round2(cashTotal + change)
      : given;

    let lastMessage = '';
    for (const g of groups) {
      const res = addTablePayment({
        tableId: table!.id,
        amount: g.amount,
        method: g.method,
        cashGiven: g.method === 'contanti' ? cashRecorded || undefined : undefined,
        note:
          note ||
          (g.indexes.length > 1
            ? `Per conto di ${g.indexes
                .map((i) => shares[i]?.personLabel)
                .filter(Boolean)
                .join(', ')}`
            : undefined),
        splitLabel:
          g.indexes.length === 1
            ? shares[g.indexes[0]]?.personLabel
            : g.indexes.map((i) => shares[i]?.personLabel).filter(Boolean).join(' + '),
      });

      if (!res.success) {
        setError(res.message || 'Pagamento non riuscito.');
        setBusy(false);
        return;
      }
      lastMessage = `Pagamento di ${euro(g.amount)} € (${g.method}) registrato.`;
    }

    setBusy(false);

    setInfo(
      change > 0
        ? `${lastMessage} Resto da restituire: ${euro(change)} €`
        : lastMessage || 'Pagamento registrato.'
    );

    // aggiorna le quote interessate
    if (allocations.length) {
      setShares((prev) =>
        prev.map((sh, i) => {
          const alloc = allocations.find((a) => a.index === i);
          if (!alloc) return sh;
          const paid = round2(sh.amountPaid + alloc.amount);
          const allocChange = alloc.method === 'contanti' ? change : 0;
          return {
            ...sh,
            amountPaid: paid,
            method: alloc.method,
            cashGiven:
              alloc.method === 'contanti'
                ? round2((sh.cashGiven || 0) + cashRecorded)
                : undefined,
            changeReturned: round2(sh.changeReturned + allocChange),
            isPaid: paid >= sh.amountDue - 0.009,
          };
        })
      );
      setActiveShare(null);
      setSelectedShares([]);
    }

    // nella modalità "Importo" il campo riparte dal nuovo saldo dovuto
    if (mode === 'diviso' && splitMode === 'importo') {
      const nextDue = round2(Math.max(0, due - value));
      setAmount(nextDue > 0 ? nextDue.toFixed(2) : '');
    }

    setNote('');
    setCashGiven('');
  };

  // ═══════════════════════════════════════════════════════════════════
  // 🧾 Chiusura del conto
  // ═══════════════════════════════════════════════════════════════════
  const handleCloseBill = () => {
    if (!table || !liveTable) return;
    const freshTable = liveTable;
    const paidTotal = getTablePaidAmount(table.id);

    if (!isFullyPaid(total, paidTotal)) {
      setError(
        `Il conto non è ancora coperto: mancano ${euro(round2(total - paidTotal))} €.`
      );
      return;
    }

    const receipt = closeBillAndGenerateReceipt({
      tableId: table.id,
      tableName: freshTable.name,
      coversCount: freshTable.coversCount || 0,
      items: freshTable.currentOrderItems || [],
      totalAmount: total,
      paymentMethod:
        paidTotal > 0 ? 'misto' : 'contanti',
      cashAmount: 0,
      cardAmount: 0,
      changeGiven: 0,
      splitDetails:
        mode === 'diviso' && shares.some((s) => s.amountPaid > 0) ? shares : undefined,
      notes: note || undefined,
    });

    onCompleted?.(receipt);
    onClose();
  };

  const canClose = !isQuick && total > 0 && isFullyPaid(total, alreadyPaid);

  // ── scorciatoie contanti ──
  const cashPresets = useMemo(() => {
    const base = cashDue > 0 ? cashDue : targetAmount;
    const round = (n: number) => Math.ceil(n);
    const set = new Set<number>();
    if (base > 0) {
      set.add(round(base));
      set.add(round(base / 2) * 2);
      set.add(round(base / 2) * 2 + 1);
      set.add(round(base / 5) * 5);
      set.add(round(base / 5) * 5 + 1);
    }
    return Array.from(set)
      .filter((v) => v > 0)
      .sort((a, b) => a - b)
      .slice(0, 5);
  }, [cashDue, targetAmount]);

  // il campo importo è nel modulo di pagamento, tranne nella modalità "Importo"
  // (dove sta dentro il pannello di divisione)
  const showAmountField = !(mode === 'diviso' && splitMode === 'importo');
  const showCashField = isSplitTarget ? cashDue > 0 : method === 'contanti';
  const changePreview = cashDue > 0 ? computeChange(givenPreview(cashGiven, valueNum), valueNum) : 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={
        <span className="flex items-center gap-2">
          <Wallet className="w-4 h-4 text-brand-300" />
          {isQuick ? 'Incasso rapido' : `Incasso — ${table?.name}`}
        </span>
      }
      subtitle={
        isQuick
          ? 'Vendita al banco senza tavolo'
          : `Totale conto ${euro(total)} € · già incassato ${euro(alreadyPaid)} €`
      }
      footer={
        <>
          {!isQuick && (
            <div className="mr-auto flex items-center gap-2">
              <span className="text-xs text-mist-500">Saldo dovuto</span>
              <Amount
                value={due}
                size="lg"
                tone={due > 0 ? 'amber' : 'mint'}
                className="whitespace-nowrap"
              />
              {allSharesPaid && <Badge tone="mint">conto coperto</Badge>}
            </div>
          )}
          <Btn variant="ghost" onClick={onClose}>
            Annulla
          </Btn>
          {!isQuick && (
            <Btn
              variant="primary"
              onClick={handleCloseBill}
              disabled={!canClose}
              className="whitespace-nowrap"
            >
              <ReceiptText className="w-4 h-4" />
              Chiudi conto
            </Btn>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {/* ── Riepilogo importi (sempre visibile) ── */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="surface-raised p-3 text-center">
            <div className="section-title">Totale</div>
            <Amount value={total} size="md" className="mt-1 block" />
          </div>
          <div className="surface-raised p-3 text-center">
            <div className="section-title">Già incassato</div>
            <Amount value={alreadyPaid} size="md" tone="mint" className="mt-1 block" />
          </div>
          <div className="surface-raised p-3 text-center">
            <div className="section-title">Da incassare</div>
            <Amount value={targetAmount} size="md" className="mt-1 block" />
            {mode === 'diviso' && shares.length > 0 && (
              <div className="mt-0.5 text-[10px] text-mist-500 tnum">
                {paidShares}/{shares.length} quote saldate
              </div>
            )}
          </div>
          <div className="surface-raised p-3 text-center">
            <div className="section-title">Restano da incassare</div>
            <Amount
              value={due}
              size="md"
              tone={due > 0 ? 'amber' : 'mint'}
              className="mt-1 block"
            />
          </div>
        </div>

        {/* ⚠️ il residuo deve essere sempre evidente */}
        {!isQuick && due > 0.009 && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-400/30 bg-amber-600/15 px-3.5 py-2.5">
            <span className="flex items-center gap-2 text-xs font-bold text-amber-400">
              <TriangleAlert className="w-4 h-4 shrink-0" />
              Restano da incassare
            </span>
            <Amount value={due} size="md" tone="amber" />
          </div>
        )}

        {/* ── Modalità ── */}
        {!isQuick && (
          <div className="flex gap-2">
            <button
              onClick={() => {
                setMode('singolo');
                setActiveShare(null);
              }}
              className={`flex-1 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                mode === 'singolo'
                  ? 'border-brand-500/50 bg-brand-500/15 text-brand-300'
                  : 'border-ink-700 bg-ink-900 text-mist-500 hover:text-mist-300'
              }`}
            >
              <Wallet className="w-4 h-4 mx-auto mb-1" />
              Pagamento unico
            </button>
            <button
              onClick={() => {
                setMode('diviso');
                setSplitTotal(due);
                setActiveShare(null);
              }}
              className={`flex-1 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                mode === 'diviso'
                  ? 'border-brand-500/50 bg-brand-500/15 text-brand-300'
                  : 'border-ink-700 bg-ink-900 text-mist-500 hover:text-mist-300'
              }`}
            >
              <SplitIcon className="w-4 h-4 mx-auto mb-1" />
              Dividi il conto
            </button>
          </div>
        )}

        {/* ── Sezione divisione (3 modalità) ── */}
        {mode === 'diviso' && !isQuick && (
          <SplitEditor
            due={due}
            total={total}
            items={items}
            mode={splitMode}
            onModeChange={handleSplitModeChange}
            peopleCount={peopleCount}
            onPeopleCountChange={setPeopleCount}
            shares={shares}
            onSharesChange={setShares}
            selected={selectedShares}
            onSelectedChange={setSelectedShares}
            splitTotal={splitTotal}
            onSplitTotalChange={setSplitTotal}
            activeShare={activeShare}
            onActiveShareChange={setActiveShare}
            amount={amount}
            onAmountChange={setAmount}
            assigns={assigns}
            onAssignsChange={setAssigns}
            onPaySelected={handlePaySelected}
          />
        )}

        {/* ── Formulario pagamento ── */}
        {/* ⚠️ Nella vendita rapida il modulo DEVE comparire: il pagamento
            unico è l'unico modo di incassare al banco. */}
        <div className="surface-raised p-3.5 space-y-3">
            {currentShare && (
              <div className="flex items-center justify-between rounded-lg bg-brand-500/10 border border-brand-500/30 px-3 py-2">
                <span className="text-xs font-bold text-brand-300">
                  Pagamento per {currentShare.personLabel}
                </span>
                <Amount value={targetAmount} size="sm" />
              </div>
            )}

            {!currentShare && selectedShares.length > 0 && (
              <div className="flex items-center justify-between rounded-lg bg-violet-400/10 border border-violet-400/30 px-3 py-2">
                <span className="text-xs font-bold text-violet-400">
                  Pagamento per conto di {selectedCount}{' '}
                  {selectedCount === 1 ? 'persona' : 'persone'}
                </span>
                <Amount value={targetAmount} size="sm" />
              </div>
            )}

            {mode === 'diviso' && splitMode === 'importo' && (
              <div className="flex items-center justify-between rounded-lg bg-brand-500/10 border border-brand-500/30 px-3 py-2">
                <span className="text-xs font-bold text-brand-300">
                  Importo da incassare
                </span>
                <Amount value={valueNum} size="sm" />
              </div>
            )}

            {!isSplitTarget && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setMethod('contanti')}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-xs font-bold transition ${
                    method === 'contanti'
                      ? 'border-mint-400/50 bg-mint-600/15 text-mint-400'
                      : 'border-ink-700 bg-ink-900 text-mist-500 hover:text-mist-300'
                  }`}
                >
                  <Banknote className="w-4 h-4" />
                  Contanti
                </button>
                <button
                  onClick={() => setMethod('carta')}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-xs font-bold transition ${
                    method === 'carta'
                      ? 'border-brand-500/50 bg-brand-500/15 text-brand-300'
                      : 'border-ink-700 bg-ink-900 text-mist-500 hover:text-mist-300'
                  }`}
                >
                  <CreditCard className="w-4 h-4" />
                  Carta
                </button>
              </div>
            )}

            {isSplitTarget && (
              <p className="text-[11px] leading-relaxed text-mist-400">
                💳 Il metodo è quello impostato su ogni persona
                {selectedCash > 0
                  ? ` · contante per ${euro(selectedCash)} €`
                  : ' · tutto con carta'}
                .
              </p>
            )}

            <div
              className={`grid gap-3 ${
                showAmountField && showCashField ? 'grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {showAmountField && (
                <Field label="Importo da incassare">
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="!text-lg font-bold tnum"
                  />
                </Field>
              )}

              {showCashField && (
                <Field label="Contante ricevuto">
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    value={cashGiven}
                    onChange={(e) => setCashGiven(e.target.value)}
                    placeholder={amount || '0.00'}
                    className="!text-lg font-bold tnum"
                  />
                </Field>
              )}
            </div>

            {showCashField && cashPresets.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {cashPresets.map((v) => (
                  <button
                    key={v}
                    onClick={() => setCashGiven(v.toFixed(2))}
                    className="rounded-lg bg-ink-800 border border-ink-600 px-3 py-1.5 text-xs font-bold tnum text-mist-300 hover:border-brand-500/40 hover:text-brand-300 transition"
                  >
                    {euro(v)}
                  </button>
                ))}
                <button
                  onClick={() => setCashGiven(cashDue.toFixed(2))}
                  className="rounded-lg bg-ink-800 border border-ink-600 px-3 py-1.5 text-xs font-bold tnum text-mist-300 hover:border-brand-500/40 hover:text-brand-300 transition"
                >
                  Esatto
                </button>
              </div>
            )}

            {showCashField && changePreview > 0 && (
              <div className="rounded-lg bg-amber-600/15 border border-amber-400/30 px-3 py-2 text-xs font-bold text-amber-400">
                Resto da restituire: {euro(changePreview)} €
              </div>
            )}

            <Field label="Nota (opzionale)">
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="es. tavolo 5, 3 persone"
              />
            </Field>

            {error && (
              <div className="rounded-xl bg-rose-600/15 border border-rose-400/30 px-3.5 py-2.5 text-xs font-semibold text-rose-400">
                {error}
              </div>
            )}
            {info && (
              <div className="rounded-xl bg-mint-600/15 border border-mint-400/30 px-3.5 py-2.5 text-xs font-semibold text-mint-400">
                {info}
              </div>
            )}

            <Btn
              variant="primary"
              size="lg"
              full
              onClick={handleRegisterPayment}
              disabled={
                busy ||
                (mode === 'diviso' && splitMode === 'importo'
                  ? valueNum <= 0
                  : targetAmount <= 0)
              }
            >
              {currentShare
                ? `Registra pagamento ${currentShare.personLabel}`
                : selectedShares.length > 0
                ? `Registra pagamento per ${selectedCount} ${
                    selectedCount === 1 ? 'persona' : 'persone'
                  }`
                : 'Registra pagamento'}
              <ArrowRight className="w-4 h-4" />
            </Btn>

            <p className="text-[11px] text-center text-mist-500">
              Puoi registrare più pagamenti (anche con metodi diversi) sullo stesso tavolo:
              il conto si chiude quando il saldo arriva a zero.
            </p>
        </div>

        {/* ── Storico pagamenti del tavolo ── */}
        {liveTable && (liveTable.payments?.length || 0) > 0 && (
          <div className="surface-raised p-3.5">
            <div className="section-title mb-2">Pagamenti registrati</div>
            <div className="space-y-1.5">
              {liveTable.payments!.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-ink-900 px-3 py-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {p.method === 'carta' ? (
                      <CreditCard className="w-3.5 h-3.5 text-brand-300 shrink-0" />
                    ) : (
                      <Banknote className="w-3.5 h-3.5 text-mint-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-mist-100 tnum">
                        {euro(p.amount)} €
                      </div>
                      <div className="text-[10px] text-mist-500 truncate">
                        {new Date(p.createdAt).toLocaleTimeString('it-IT', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        {p.splitLabel ? ` · ${p.splitLabel}` : ''}
                        {p.cashierName ? ` · ${p.cashierName}` : ''}
                        {p.changeGiven > 0 ? ` · resto ${euro(p.changeGiven)} €` : ''}
                      </div>
                    </div>
                  </div>
                  <Badge tone={p.method === 'carta' ? 'brand' : 'mint'}>
                    {p.method === 'carta' ? 'carta' : 'contanti'}
                  </Badge>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};

/** contante ricevuto (con fallback sull'importo) — usato per l'anteprima del resto */
function givenPreview(cashGiven: string, value: number): number {
  if (!cashGiven) return value;
  const n = Number(cashGiven.replace(',', '.'));
  return Number.isFinite(n) ? n : value;
}
