/**
 * 🧩 Divisione del conto — tre modalità in una sola schermata
 *
 *  1) 👥 Persone      → divisione equa (fino a 100 persone)
 *  2) 🧾 Per articolo → ogni piatto viene assegnato a una persona
 *  3) 💶 Importo      → incasso parziale di un importo a piacere
 *
 * Il componente è "controllato": lo stato (quote, selezione, assegnazioni,
 * importo) resta nel PaymentModal, che è il proprietario dei dati e del
 * pagamento. Qui sotto ci sono solo presentazione e calcoli derivati.
 *
 * ⚡ Performance: le liste (persone, articoli) sono componenti `memo` e i
 *    calcoli sono in `useMemo`: scrivere nel modulo di pagamento NON
 *    ridisegna le 100 quote.
 */

import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  Check,
  CreditCard,
  ListOrdered,
  Minus,
  Plus,
  Shuffle,
  TriangleAlert,
  Users,
  Wallet,
} from 'lucide-react';
import { OrderItem, PaymentSplitRecord } from '../types';
import { Amount, Badge, Btn, EmptyState, Field, Input, SectionTitle, euro } from './ui';
import { round2, unassignedAmount } from '../utils/cassa';

// ═══════════════════════════════════════════════════════════════════
// 📐 Costanti
// ═══════════════════════════════════════════════════════════════════

export type SplitMode = 'persone' | 'articoli' | 'importo';

const MIN_PEOPLE = 2;
const MAX_PEOPLE = 100;
/** oltre questo numero di persone la lista passa alla griglia compatta */
const COMPACT_FROM = 12;

/** Colori del "badge persona" (solo token del tema) */
const PERSON_CHIPS = [
  'bg-brand-500/20 text-brand-300 border-brand-500/40',
  'bg-mint-600/20 text-mint-400 border-mint-400/40',
  'bg-violet-400/20 text-violet-400 border-violet-400/40',
  'bg-amber-600/20 text-amber-400 border-amber-400/40',
  'bg-rose-600/20 text-rose-400 border-rose-400/40',
];

const personChip = (index: number): string =>
  PERSON_CHIPS[index % PERSON_CHIPS.length];

const clampPeople = (n: number): number =>
  Math.max(MIN_PEOPLE, Math.min(MAX_PEOPLE, Math.round(n) || MIN_PEOPLE));

/** quota vuota (la lista delle quote cresce con il numero di persone) */
const emptyShare = (index: number): PaymentSplitRecord => ({
  id: `split_${index}`,
  personLabel: `Persona ${index + 1}`,
  amountDue: 0,
  amountPaid: 0,
  method: 'contanti',
  changeReturned: 0,
  isPaid: false,
});

export interface SplitEditorProps {
  /** totale del conto (tavolo) */
  total: number;
  /** saldo ancora dovuto sul tavolo */
  due: number;
  /** voci della comanda (usate dalla divisione "per articolo") */
  items: OrderItem[];
  /** modalità di divisione attiva */
  mode: SplitMode;
  onModeChange: (m: SplitMode) => void;
  /** numero di persone (2…100) */
  peopleCount: number;
  onPeopleCountChange: (n: number) => void;
  /** quote delle persone */
  shares: PaymentSplitRecord[];
  onSharesChange: React.Dispatch<React.SetStateAction<PaymentSplitRecord[]>>;
  /** indici delle persone selezionate */
  selected: number[];
  onSelectedChange: React.Dispatch<React.SetStateAction<number[]>>;
  /** totale da dividere */
  splitTotal: number;
  onSplitTotalChange: (n: number) => void;
  /** persona con pagamento in corso */
  activeShare: number | null;
  onActiveShareChange: (i: number | null) => void;
  /** importo da incassare (testo grezzo) */
  amount: string;
  onAmountChange: (v: string) => void;
  /** assegna gli articoli alle persone (itemId → indice, -1 = non assegnato) */
  assigns: Record<string, number>;
  onAssignsChange: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  /** chiede di incassare per conto delle persone selezionate */
  onPaySelected: () => void;
}

// ═══════════════════════════════════════════════════════════════════
// 👥 Stepper del numero di persone
// ═══════════════════════════════════════════════════════════════════

const PeopleStepper = memo(function PeopleStepper({
  peopleCount,
  onPeopleCountChange,
}: {
  peopleCount: number;
  onPeopleCountChange: (n: number) => void;
}) {
  const [text, setText] = useState(String(peopleCount));

  useEffect(() => {
    setText(String(peopleCount));
  }, [peopleCount]);

  const commit = () => {
    const parsed = Number(text.replace(',', '.'));
    const next = clampPeople(Number.isFinite(parsed) ? parsed : peopleCount);
    setText(String(next));
    if (next !== peopleCount) onPeopleCountChange(next);
  };

  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <Users className="w-4 h-4 text-mist-500" />
        <span className="text-xs font-bold text-mist-300">Persone</span>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-label="Meno persone"
          onClick={() => onPeopleCountChange(clampPeople(peopleCount - 1))}
          className="btn-soft btn-sm !px-2"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <Input
          small
          value={text}
          inputMode="numeric"
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            }
          }}
          className="!w-16 text-center text-sm font-bold tnum"
          aria-label="Numero di persone"
        />
        <button
          type="button"
          aria-label="Più persone"
          onClick={() => onPeopleCountChange(clampPeople(peopleCount + 1))}
          className="btn-soft btn-sm !px-2"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
});

// ═══════════════════════════════════════════════════════════════════
// 📝 Totale da dividere (editabile)
// ═══════════════════════════════════════════════════════════════════

const TotalField = memo(function TotalField({
  splitTotal,
  due,
  onSplitTotalChange,
}: {
  splitTotal: number;
  due: number;
  onSplitTotalChange: (n: number) => void;
}) {
  const [text, setText] = useState(splitTotal > 0 ? splitTotal.toFixed(2) : '');
  const lastEmitted = useRef<number>(splitTotal);

  // il padre cambia il totale (es. si entra nella divisione) → il testo segue
  useEffect(() => {
    if (round2(lastEmitted.current) === round2(splitTotal)) return;
    setText(splitTotal > 0 ? splitTotal.toFixed(2) : '');
    lastEmitted.current = splitTotal;
  }, [splitTotal]);

  const handleChange = (value: string) => {
    setText(value);
    const parsed = Number(value.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const next = round2(parsed);
    lastEmitted.current = next;
    onSplitTotalChange(next);
  };

  const over = round2(splitTotal - due) > 0.009;

  return (
    <div className="space-y-1.5">
      <Field
        label="Totale da dividere"
        hint="Scrivi l'importo da spartire: viene diviso in automatico."
      >
        <div className="relative">
          <Input
            type="number"
            inputMode="decimal"
            step="0.01"
            value={text}
            onChange={(e) => handleChange(e.target.value)}
            className="!pr-10 tnum"
            placeholder={due > 0 ? due.toFixed(2) : '0.00'}
          />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-mist-500">
            €
          </span>
        </div>
      </Field>
      {over && (
        <p className="flex items-start gap-1.5 text-[11px] font-semibold text-amber-400">
          <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" />
          Il totale da dividere è superiore al saldo dovuto ({euro(due)} €): non
          si potrà incassare più di quanto manca.
        </p>
      )}
    </div>
  );
});

// ═══════════════════════════════════════════════════════════════════
// 💳 Metodo di pagamento della persona
// ═══════════════════════════════════════════════════════════════════

const MethodButtons = memo(function MethodButtons({
  method,
  onChange,
}: {
  method: 'contanti' | 'carta';
  onChange: (m: 'contanti' | 'carta') => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[10px] uppercase tracking-wide text-mist-500 mr-1">
        Paga con
      </span>
      {(['contanti', 'carta'] as const).map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => onChange(m)}
          className={`rounded-lg px-2.5 py-1 text-[10px] font-bold uppercase transition ${
            method === m
              ? 'bg-brand-500/20 text-brand-300 border border-brand-500/40'
              : 'bg-ink-850 text-mist-500 border border-ink-700 hover:text-mist-300'
          }`}
        >
          {m === 'contanti' ? 'Contanti' : 'Carta'}
        </button>
      ))}
    </div>
  );
});

// ═══════════════════════════════════════════════════════════════════
// 👤 Riga dettagliata (fino a 11 persone)
// ═══════════════════════════════════════════════════════════════════

interface PersonActions {
  onToggleCheck: (i: number) => void;
  onToggleMethod: (i: number, m: 'contanti' | 'carta') => void;
  onPay: (i: number) => void;
}

const PersonRow = memo(function PersonRow({
  share,
  index,
  checked,
  active,
  onToggleCheck,
  onToggleMethod,
  onPay,
}: PersonActions & {
  share: PaymentSplitRecord;
  index: number;
  checked: boolean;
  active: boolean;
}) {
  const done = share.isPaid;
  const method = share.method === 'carta' ? 'carta' : 'contanti';
  const owed = round2(share.amountDue - share.amountPaid);

  return (
    <div
      className={`rounded-xl border px-3 py-2.5 transition ${
        done
          ? 'border-mint-400/40 bg-mint-600/15'
          : active
          ? 'border-brand-500/50 bg-brand-500/10'
          : checked
          ? 'border-violet-400/40 bg-violet-400/10'
          : 'border-ink-700 bg-ink-900'
      }`}
    >
      <div className="flex items-center gap-2.5">
        {/* ☑️ selezione multipla (pagare per conto di più persone) */}
        {!done && (
          <button
            type="button"
            aria-label={`Seleziona ${share.personLabel}`}
            onClick={() => onToggleCheck(index)}
            className={`h-5 w-5 shrink-0 rounded-md border flex items-center justify-center transition ${
              checked
                ? 'bg-violet-400 border-violet-400 text-ink-950'
                : 'border-ink-600 bg-ink-850 text-transparent hover:border-violet-400/60'
            }`}
          >
            <Check className="w-3.5 h-3.5" strokeWidth={3} />
          </button>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-mist-100">
              {share.personLabel}
            </span>
            {done && <Badge tone="mint">✓ Pagato</Badge>}
            {!done && share.amountPaid > 0 && <Badge tone="amber">parziale</Badge>}
            {checked && !done && <Badge tone="neutral">selezionato</Badge>}
          </div>
          <div className="mt-0.5 flex items-center gap-2 flex-wrap">
            <Amount value={share.amountDue} size="sm" />
            {done && share.changeReturned > 0 && (
              <span className="text-[10px] text-mist-500">
                resto {euro(share.changeReturned)} €
              </span>
            )}
            {!done && share.amountPaid > 0 && (
              <span className="text-[10px] text-mint-400">
                pagati {euro(share.amountPaid)} €
              </span>
            )}
            {!done && share.amountPaid === 0 && owed !== share.amountDue && (
              <span className="text-[10px] text-mist-500">
                deve {euro(owed)} €
              </span>
            )}
          </div>
        </div>

        {done ? (
          <Check className="w-4 h-4 text-mint-400 shrink-0" />
        ) : (
          <button
            type="button"
            onClick={() => onPay(index)}
            className={`btn-sm rounded-lg px-3 py-1.5 text-[11px] font-bold transition shrink-0 ${
              active
                ? 'bg-brand-500 text-ink-950'
                : 'bg-ink-800 text-mist-300 border border-ink-600 hover:border-brand-500/40 hover:text-brand-300'
            }`}
          >
            {active ? 'Annulla' : 'Paga'}
          </button>
        )}
      </div>

      {/* 💳 metodo di pagamento della persona */}
      {!done && (
        <div className="mt-2 flex items-center gap-1.5 border-t border-ink-700/70 pt-2">
          <MethodButtons
            method={method}
            onChange={(m) => onToggleMethod(index, m)}
          />
        </div>
      )}
    </div>
  );
});

// ═══════════════════════════════════════════════════════════════════
// 🧱 Tile compatto (12+ persone)
// ═══════════════════════════════════════════════════════════════════

/**
 * 🧱 Testa della tile (checkbox + badge numerato): non cambia quando
 *    l'importo della quota cambia → resta ferma mentre si digita.
 */
const TileHead = memo(function TileHead({
  index,
  label,
  checked,
  done,
  onToggleCheck,
}: {
  index: number;
  label: string;
  checked: boolean;
  done: boolean;
  onToggleCheck: (i: number) => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      {!done && (
        <button
          type="button"
          aria-label={`Seleziona ${label}`}
          onClick={() => onToggleCheck(index)}
          className={`h-4 w-4 shrink-0 rounded border flex items-center justify-center transition ${
            checked
              ? 'bg-violet-400 border-violet-400 text-ink-950'
              : 'border-ink-600 bg-ink-850 text-transparent hover:border-violet-400/60'
          }`}
        >
          <Check className="w-3 h-3" strokeWidth={3} />
        </button>
      )}
      <span
        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[10px] font-bold tnum ${personChip(
          index
        )}`}
        title={label}
      >
        {index + 1}
      </span>
      {done && <Check className="w-3.5 h-3.5 text-mint-400 shrink-0" />}
    </div>
  );
});

/** 💳 Metodo di pagamento della tile (icona che cambia) */
const TileMethod = memo(function TileMethod({
  index,
  label,
  method,
  onToggleMethod,
}: {
  index: number;
  label: string;
  method: 'contanti' | 'carta';
  onToggleMethod: (i: number, m: 'contanti' | 'carta') => void;
}) {
  return (
    <div className="mt-1 flex items-center gap-1">
      <button
        type="button"
        title={
          method === 'contanti'
            ? `Contanti · cambia metodo di ${label}`
            : `Carta · cambia metodo di ${label}`
        }
        aria-label={`Cambia metodo di pagamento di ${label}`}
        onClick={() =>
          onToggleMethod(index, method === 'contanti' ? 'carta' : 'contanti')
        }
        className={`flex h-6 w-6 items-center justify-center rounded-md border transition ${
          method === 'contanti'
            ? 'bg-mint-600/20 text-mint-400 border-mint-400/40'
            : 'bg-brand-500/20 text-brand-300 border-brand-500/40'
        }`}
      >
        {method === 'contanti' ? (
          <Banknote className="w-3.5 h-3.5" />
        ) : (
          <CreditCard className="w-3.5 h-3.5" />
        )}
      </button>
      <span className="text-[9px] font-bold uppercase tracking-wide text-mist-500">
        {method === 'contanti' ? 'contanti' : 'carta'}
      </span>
    </div>
  );
});

/**
 * 🧱 Tile compatto (12+ persone).
 * ⚡ La testa e il metodo sono componenti `memo` separati: cambiando il
 *    totale da dividere si ridisegna solo l'importo, non tutta la tile.
 */
const CompactTile = memo(function CompactTile({
  share,
  index,
  checked,
  active,
  onToggleCheck,
  onToggleMethod,
  onPay,
}: PersonActions & {
  share: PaymentSplitRecord;
  index: number;
  checked: boolean;
  active: boolean;
}) {
  const done = share.isPaid;
  const method = share.method === 'carta' ? 'carta' : 'contanti';

  return (
    <div
      className={`rounded-xl border px-2 py-1.5 transition ${
        done
          ? 'border-mint-400/40 bg-mint-600/15'
          : active
          ? 'border-brand-500/50 bg-brand-500/10'
          : checked
          ? 'border-violet-400/40 bg-violet-400/10'
          : 'border-ink-700 bg-ink-900'
      }`}
    >
      <TileHead
        index={index}
        label={share.personLabel}
        checked={checked}
        done={done}
        onToggleCheck={onToggleCheck}
      />

      <button
        type="button"
        onClick={() => onPay(index)}
        className={`mt-1 w-full text-left ${done ? '' : 'hover:opacity-80'}`}
        title={done ? 'Quota già saldata' : `Incassa ${share.personLabel}`}
      >
        <Amount
          value={share.amountDue}
          size="sm"
          tone={done ? 'mint' : 'default'}
        />
      </button>

      {!done && (
        <TileMethod
          index={index}
          label={share.personLabel}
          method={method}
          onToggleMethod={onToggleMethod}
        />
      )}
    </div>
  );
});

// ═══════════════════════════════════════════════════════════════════
// 👥 Griglia delle persone
// ═══════════════════════════════════════════════════════════════════

const PeopleGrid = memo(function PeopleGrid({
  shares,
  selected,
  activeShare,
  onToggleCheck,
  onToggleMethod,
  onPay,
}: PersonActions & {
  shares: PaymentSplitRecord[];
  selected: number[];
  activeShare: number | null;
}) {
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const compact = shares.length >= COMPACT_FROM;

  if (compact) {
    return (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {shares.map((s, i) => (
          <CompactTile
            key={s.id}
            share={s}
            index={i}
            checked={selectedSet.has(i)}
            active={activeShare === i}
            onToggleCheck={onToggleCheck}
            onToggleMethod={onToggleMethod}
            onPay={onPay}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {shares.map((s, i) => (
        <PersonRow
          key={s.id}
          share={s}
          index={i}
          checked={selectedSet.has(i)}
          active={activeShare === i}
          onToggleCheck={onToggleCheck}
          onToggleMethod={onToggleMethod}
          onPay={onPay}
        />
      ))}
    </div>
  );
});

// ═══════════════════════════════════════════════════════════════════
// 🧾 Lista articoli (divisione per articolo)
// ═══════════════════════════════════════════════════════════════════

const ItemsPanel = memo(function ItemsPanel({
  items,
  assigns,
  shares,
  billTotal: tableTotal,
  onAssign,
  onAutoAssign,
}: {
  items: OrderItem[];
  assigns: Record<string, number>;
  shares: PaymentSplitRecord[];
  /** totale del conto sul tavolo (per un confronto con gli articoli) */
  billTotal: number;
  onAssign: (itemId: string, person: number) => void;
  onAutoAssign: () => void;
}) {
  const [openItem, setOpenItem] = useState<string | null>(null);

  const billTotal = useMemo(
    () =>
      round2(
        items.reduce(
          (acc, it) => acc + (Number(it.price) || 0) * (Number(it.quantity) || 0),
          0
        )
      ),
    [items]
  );
  const left = useMemo(() => unassignedAmount(items, assigns), [items, assigns]);
  const assigned = round2(billTotal - left);

  if (items.length === 0) {
    return (
      <EmptyState
        icon={<ListOrdered className="w-6 h-6" />}
        title="Nessun articolo nel conto"
        description="Il tavolo non ha voci in comanda: usa la divisione per persone."
      />
    );
  }

  return (
    <div className="space-y-3">
      {/* 📊 totale conto / assegnato / da assegnare */}
      <div className="grid grid-cols-3 gap-2">
        <div className="surface-raised p-2.5 text-center">
          <div className="section-title">Totale conto</div>
          <Amount value={billTotal} size="sm" className="mt-1 block" />
        </div>
        <div className="surface-raised p-2.5 text-center">
          <div className="section-title">Assegnato</div>
          <Amount value={assigned} size="sm" tone="mint" className="mt-1 block" />
        </div>
        <div className="surface-raised p-2.5 text-center">
          <div className="section-title">Da assegnare</div>
          <Amount
            value={left}
            size="sm"
            tone={left > 0 ? 'amber' : 'mint'}
            className="mt-1 block"
          />
        </div>
      </div>

      {left > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-600/15 px-3 py-2.5 text-[11px] font-semibold text-amber-400">
          <TriangleAlert className="w-4 h-4 shrink-0 mt-px" />
          <span>
            Restano <strong className="tnum">{euro(left)} €</strong> da assegnare
            a una persona: il conto non può essere chiuso finché non sono
            distribuiti tutti gli articoli.
          </span>
        </div>
      )}

      {tableTotal > 0 && round2(tableTotal - billTotal) !== 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-ink-600 bg-ink-800 px-3 py-2 text-[11px] font-semibold text-mist-300">
          <TriangleAlert className="w-4 h-4 shrink-0 mt-px text-amber-400" />
          <span>
            Gli articoli sommano{' '}
            <strong className="tnum text-mist-100">{euro(billTotal)} €</strong> ma
            il conto del tavolo è di{' '}
            <strong className="tnum text-mist-100">{euro(tableTotal)} €</strong>:
            controlla il totale del tavolo prima di chiudere.
          </span>
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <SectionTitle>Articoli del conto</SectionTitle>
        <Btn size="sm" onClick={onAutoAssign} disabled={left <= 0}>
          <Shuffle className="w-3.5 h-3.5" />
          Ripartisci in automatico
        </Btn>
      </div>

      <div className="space-y-1.5">
        {items.map((item) => {
          const line = round2(
            (Number(item.price) || 0) * (Number(item.quantity) || 0)
          );
          const who = assigns[item.id];
          const assignedTo = who !== undefined && who >= 0 ? who : null;
          const open = openItem === item.id;

          return (
            <div
              key={item.id}
              className={`rounded-xl border transition ${
                open
                  ? 'border-brand-500/40 bg-brand-500/10'
                  : 'border-ink-700 bg-ink-900'
              }`}
            >
              <button
                type="button"
                onClick={() => setOpenItem(open ? null : item.id)}
                className="flex w-full items-center gap-2 px-2.5 py-2 text-left"
              >
                <span
                  className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-[10px] font-bold tnum ${
                    assignedTo !== null
                      ? personChip(assignedTo)
                      : 'bg-amber-600/20 text-amber-400 border-amber-400/40'
                  }`}
                  title={
                    assignedTo !== null
                      ? `Assegnato a P.${assignedTo + 1}`
                      : 'Non assegnato'
                  }
                >
                  {assignedTo !== null ? assignedTo + 1 : '—'}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-bold text-mist-100">
                    {item.name}
                  </span>
                  <span className="block text-[10px] text-mist-500 tnum">
                    {item.quantity} × {euro(item.price)} €
                    {item.notes ? ` · ${item.notes}` : ''}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-bold tnum text-mist-200">
                  {euro(line)} €
                </span>
              </button>

              {assignedTo === null && !open && (
                <div className="px-2.5 pb-2 -mt-0.5">
                  <Badge tone="amber">Non assegnato</Badge>
                </div>
              )}

              {open && (
                <div className="border-t border-ink-700 px-2.5 py-2">
                  <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-mist-500">
                    Assegna a
                  </div>
                  <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto scrollbar-thin">
                    <button
                      type="button"
                      onClick={() => {
                        onAssign(item.id, -1);
                        setOpenItem(null);
                      }}
                      className="rounded-lg border border-amber-400/40 bg-amber-600/15 px-2.5 py-1 text-[10px] font-bold uppercase text-amber-400"
                    >
                      Non assegnato
                    </button>
                    {shares.map((s, i) => (
                      <button
                        key={s.id}
                        type="button"
                        title={`Assegna a ${s.personLabel}`}
                        onClick={() => {
                          onAssign(item.id, i);
                          setOpenItem(null);
                        }}
                        className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold tnum transition ${personChip(
                          i
                        )} ${
                          assignedTo === i
                            ? ''
                            : 'opacity-50 hover:opacity-100'
                        }`}
                      >
                        P.{i + 1}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
});

// ═══════════════════════════════════════════════════════════════════
// 💶 Incasso di un importo a piacere
// ═══════════════════════════════════════════════════════════════════

const AmountPanel = memo(function AmountPanel({
  due,
  amount,
  onAmountChange,
}: {
  due: number;
  amount: string;
  onAmountChange: (v: string) => void;
}) {
  const value = Number(amount.replace(',', '.'));
  const current = Number.isFinite(value) ? round2(value) : 0;
  const left = round2(Math.max(0, due - current));

  const presets = useMemo(() => {
    const base = due > 0 ? due : 0;
    return [
      { label: '25%', value: round2(base * 0.25) },
      { label: '50%', value: round2(base * 0.5) },
      { label: '75%', value: round2(base * 0.75) },
      { label: '100%', value: round2(base) },
      { label: 'Esatto', value: round2(base) },
    ];
  }, [due]);

  const nudge = (delta: number) => {
    const next = round2(Math.max(0, current + delta));
    onAmountChange(next.toFixed(2));
  };

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-brand-500/30 bg-brand-500/10 px-3.5 py-3 text-center">
        <div className="section-title">Incassi ora</div>
        <Amount value={current} size="xl" className="mt-1 block" />
        <div className="mt-1.5 text-xs text-mist-400">
          Restano sul tavolo{' '}
          <strong className="tnum text-amber-400">{euro(left)} €</strong>
        </div>
      </div>

      <Field label="Importo da incassare">
        <Input
          type="number"
          inputMode="decimal"
          step="0.01"
          value={amount}
          onChange={(e) => onAmountChange(e.target.value)}
          className="!text-2xl font-bold tnum"
        />
      </Field>

      <div className="flex flex-wrap gap-2">
        {presets.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => onAmountChange(p.value.toFixed(2))}
            className="rounded-lg bg-ink-800 border border-ink-600 px-3 py-1.5 text-xs font-bold tnum text-mist-300 hover:border-brand-500/40 hover:text-brand-300 transition"
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        {[-10, -5, 5, 10].map((delta) => (
          <button
            key={delta}
            type="button"
            onClick={() => nudge(delta)}
            className="rounded-lg bg-ink-800 border border-ink-600 px-3 py-1.5 text-xs font-bold tnum text-mist-300 hover:border-brand-500/40 hover:text-brand-300 transition"
          >
            {delta > 0 ? `+${delta}` : delta} €
          </button>
        ))}
      </div>

      <p className="text-[11px] leading-relaxed text-mist-500">
        L'incasso parziale lascia il resto aperto sul tavolo: il conto si chiude
        solo quando il saldo arriva a zero.
      </p>
    </div>
  );
});

// ═══════════════════════════════════════════════════════════════════
// 🧩 Componente principale
// ═══════════════════════════════════════════════════════════════════

const SplitEditorView: React.FC<SplitEditorProps> = ({
  due,
  total,
  items,
  mode,
  onModeChange,
  peopleCount,
  onPeopleCountChange,
  shares,
  onSharesChange,
  selected,
  onSelectedChange,
  splitTotal,
  onSplitTotalChange,
  activeShare,
  onActiveShareChange,
  amount,
  onAmountChange,
  assigns,
  onAssignsChange,
  onPaySelected,
}) => {
  // ── selezione multipla ──
  const selectedSum = useMemo(
    () =>
      round2(
        selected.reduce((acc, i) => {
          const s = shares[i];
          if (!s) return acc;
          return acc + Math.max(0, round2(s.amountDue - s.amountPaid));
        }, 0)
      ),
    [selected, shares]
  );
  const selectedCount = useMemo(
    () => selected.filter((i) => !shares[i]?.isPaid).length,
    [selected, shares]
  );

  // ── gestione delle persone ──
  // ⚠️ due avvertenze:
  //   1) si usa sempre l'updater funzionale: due tocchi ravvicinati
  //      (selezione multipla) non devono perdersi l'ultimo cambiamento;
  //   2) le callback sono stabili (useCallback): senza questo i `memo`
  //      delle 100 tile non scattano e ogni digitazione ridisegna tutto.
  const toggleCheck = useCallback(
    (i: number) => {
      onSelectedChange((prev) =>
        prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i]
      );
      if (activeShare !== null) onActiveShareChange(null);
    },
    [onSelectedChange, onActiveShareChange, activeShare]
  );

  const toggleMethod = useCallback(
    (i: number, m: 'contanti' | 'carta') => {
      onSharesChange((prev) => {
        // la lista delle quote può essere più corta (cresce con le persone):
        // si riempie fino all'indice richiesto
        const next = [...prev];
        for (let k = prev.length; k <= i; k++) next.push(emptyShare(k));
        next[i] = { ...next[i], method: m };
        return next;
      });
    },
    [onSharesChange]
  );

  const payPerson = useCallback(
    (i: number) => {
      if (activeShare === i) {
        onActiveShareChange(null);
        return;
      }
      onSelectedChange([]);
      onActiveShareChange(i);
    },
    [activeShare, onActiveShareChange, onSelectedChange]
  );

  // ── assegnazione degli articoli ──
  const assignItem = useCallback(
    (itemId: string, person: number) => {
      onAssignsChange((prev) => ({ ...prev, [itemId]: person }));
    },
    [onAssignsChange]
  );

  const autoAssign = useCallback(() => {
    if (items.length === 0) return;
    // carico equilibrato: ogni articolo va alla persona con il totale più basso
    onAssignsChange((prev) => {
      const totals = new Array(peopleCount).fill(0);
      const next: Record<string, number> = { ...prev };
      const pending = items
        .filter((it) => {
          const who = prev[it.id];
          return who === undefined || who < 0;
        })
        .sort(
          (a, b) =>
            (b.price || 0) * (b.quantity || 0) -
            (a.price || 0) * (a.quantity || 0)
        );
      for (const it of pending) {
        let best = 0;
        for (let i = 1; i < peopleCount; i++) {
          if (totals[i] < totals[best]) best = i;
        }
        next[it.id] = best;
        totals[best] = round2(
          totals[best] + (Number(it.price) || 0) * (Number(it.quantity) || 0)
        );
      }
      return next;
    });
  }, [items, peopleCount, onAssignsChange]);

  // ── riepilogo delle quote ──
  const paidShares = shares.filter((s) => s.isPaid).length;
  const splitPaid = round2(shares.reduce((acc, s) => acc + (s.amountPaid || 0), 0));
  const splitBase = round2(shares.reduce((acc, s) => acc + (s.amountDue || 0), 0));
  const restano = round2(Math.max(0, splitBase - splitPaid));

  return (
    <div className="surface-raised p-3.5 space-y-3.5">
      {/* ── modalità di divisione ── */}
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            { id: 'persone', label: 'Persone', Icon: Users },
            { id: 'articoli', label: 'Per articolo', Icon: ListOrdered },
            { id: 'importo', label: 'Importo', Icon: Wallet },
          ] as const
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => onModeChange(id)}
            className={`rounded-xl border px-2 py-2.5 text-[11px] font-bold transition ${
              mode === id
                ? 'border-brand-500/50 bg-brand-500/15 text-brand-300'
                : 'border-ink-700 bg-ink-900 text-mist-500 hover:text-mist-300'
            }`}
          >
            <Icon className="w-4 h-4 mx-auto mb-1" />
            {label}
          </button>
        ))}
      </div>

      {/* ── MODALITÀ 1 · Persone ── */}
      {mode === 'persone' && (
        <>
          <TotalField
            splitTotal={splitTotal}
            due={due}
            onSplitTotalChange={onSplitTotalChange}
          />
          <PeopleStepper
            peopleCount={peopleCount}
            onPeopleCountChange={onPeopleCountChange}
          />
          <PeopleGrid
            shares={shares}
            selected={selected}
            activeShare={activeShare}
            onToggleCheck={toggleCheck}
            onToggleMethod={toggleMethod}
            onPay={payPerson}
          />
        </>
      )}

      {/* ── MODALITÀ 2 · Per articolo ── */}
      {mode === 'articoli' && (
        <>
          <ItemsPanel
            items={items}
            assigns={assigns}
            shares={shares}
            billTotal={total}
            onAssign={assignItem}
            onAutoAssign={autoAssign}
          />
          <PeopleStepper
            peopleCount={peopleCount}
            onPeopleCountChange={onPeopleCountChange}
          />
          <PeopleGrid
            shares={shares}
            selected={selected}
            activeShare={activeShare}
            onToggleCheck={toggleCheck}
            onToggleMethod={toggleMethod}
            onPay={payPerson}
          />
        </>
      )}

      {/* ── MODALITÀ 3 · Importo ── */}
      {mode === 'importo' && (
        <AmountPanel
          due={due}
          amount={amount}
          onAmountChange={onAmountChange}
        />
      )}

      {/* ── riepilogo quote ── */}
      {mode !== 'importo' && shares.length > 0 && (
        <div className="rounded-xl border border-ink-700 bg-ink-900 px-3 py-2.5 space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-mist-400">Quote saldate</span>
            <span className="font-bold text-mist-200 tnum">
              {paidShares}/{shares.length}
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-mist-400">Restano da incassare (nella divisione)</span>
            <span
              className={`font-bold tnum ${
                restano > 0.009 ? 'text-amber-400' : 'text-mint-400'
              }`}
            >
              {euro(restano)} €
            </span>
          </div>
        </div>
      )}

      {/* ── barra multi-selezione ── */}
      {mode !== 'importo' && selectedCount > 0 && (
        <div className="sticky bottom-0 z-10 rounded-xl border border-violet-400/40 bg-ink-850/95 px-3 py-2.5 backdrop-blur">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-violet-400">
                {selectedCount}{' '}
                {selectedCount === 1 ? 'persona selezionata' : 'persone selezionate'}
              </div>
              <div className="text-xs font-bold text-mist-100 tnum">
                Totale {euro(selectedSum)} €
              </div>
            </div>
            <Btn variant="primary" size="sm" onClick={onPaySelected}>
              Paga per conto di {selectedCount}{' '}
              {selectedCount === 1 ? 'persona' : 'persone'}
            </Btn>
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * 🧠 Memoizzato: digitare nel modulo di pagamento (contante ricevuto,
 *    nota…) NON ridisegna le 100 quote del conto.
 */
export const SplitEditor = React.memo(SplitEditorView);
