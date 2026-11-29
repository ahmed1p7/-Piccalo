// ═══════════════════════════════════════════════════════════════════
// 🧪 Test 1.7.0 — magazzino a due depoti, allerte a due livelli,
//    lista ordini al fornitore, divisione del conto per articoli.
// ═══════════════════════════════════════════════════════════════════
import {
  defaultDepot,
  criticalLevelOf,
  getStockStatus,
  itemsNeedingOrder,
  buildOrderList,
  summarizeStock,
  splitByDepot,
} from '../src/utils/stock';
import {
  splitByItems,
  splitEqualRemainder,
  unassignedAmount,
  round2,
} from '../src/utils/cassa';
import type { InventoryItem, OrderItem } from '../src/types';

let passed = 0;
let failed = 0;

function check(name: string, condition: boolean, extra?: any) {
  if (condition) {
    passed++;
    console.log(`  ✅ ${name}`);
  } else {
    failed++;
    console.log(`  ❌ ${name}`, extra !== undefined ? JSON.stringify(extra) : '');
  }
}

const item = (over: Partial<InventoryItem>): InventoryItem => ({
  id: 'x',
  name: 'Prodotto',
  type: 'materiale',
  category: 'cibo',
  depot: 'cucina',
  currentQuantity: 10,
  minThreshold: 3,
  criticalThreshold: 1,
  unit: 'pz',
  supplier: 'Fornitore Uno',
  ...over,
});

// ═══════════════════════════════════════════════════════════════════
console.log('\n── Magazzino: appartenenza (bar / cucina) ──');
// ═══════════════════════════════════════════════════════════════════
{
  check('bevande → bar', defaultDepot({ category: 'bevande' }) === 'bar');
  check('cibo → cucina', defaultDepot({ category: 'cibo' }) === 'cucina');
  check('packaging → cucina', defaultDepot({ category: 'packaging' }) === 'cucina');
  check('pulizia → bar', defaultDepot({ category: 'pulizia' }) === 'bar');
  check('altro → bar', defaultDepot({ category: 'altro' }) === 'bar');
  check(
    'depot già impostato → non viene cambiato',
    defaultDepot({ depot: 'bar', category: 'cibo' }) === 'bar'
  );
  check(
    'senza categoria → bar (default)',
    defaultDepot({}) === 'bar'
  );

  const items: InventoryItem[] = [
    item({ id: 'a', depot: 'bar', category: 'bevande', name: 'Birra' }),
    item({ id: 'b', depot: 'cucina', category: 'cibo', name: 'Farina' }),
    item({ id: 'c', category: 'bevande', name: 'Caffè', depot: undefined } as unknown as InventoryItem),
  ];
  const byDepot = splitByDepot(items);
  check('splitByDepot: 2 al bar', byDepot.bar.length === 2, byDepot);
  check('splitByDepot: 1 in cucina', byDepot.cucina.length === 1, byDepot);
}

// ═══════════════════════════════════════════════════════════════════
console.log('\n── Magazzino: due livelli di allerta ──');
// ═══════════════════════════════════════════════════════════════════
{
  const ok = getStockStatus(item({ currentQuantity: 20, minThreshold: 5, criticalThreshold: 2 }));
  check('quantità sopra soglia → Disponibile', ok.status === 'ok' && ok.tone === 'mint', ok);

  const low = getStockStatus(item({ currentQuantity: 4, minThreshold: 5, criticalThreshold: 2 }));
  check('sotto la minima → In esaurimento (giallo)', low.status === 'quasi_finito' && low.tone === 'amber', low);

  const crit = getStockStatus(item({ currentQuantity: 2, minThreshold: 5, criticalThreshold: 2 }));
  check('alla soglia critica → Esaurito (rosso)', crit.status === 'esaurito' && crit.tone === 'rose', crit);

  const out = getStockStatus(item({ currentQuantity: 0, minThreshold: 5, criticalThreshold: 2 }));
  check('quantità 0 → Esaurito', out.status === 'esaurito', out);

  const noCrit = getStockStatus(
    item({ currentQuantity: 3, minThreshold: 3, criticalThreshold: undefined })
  );
  check('senza soglia critica → usa la minima', noCrit.status === 'esaurito', noCrit);

  check(
    'criticalLevelOf: usa criticalThreshold',
    criticalLevelOf(item({ criticalThreshold: 7, minThreshold: 3 })) === 7
  );
  check(
    'criticalLevelOf: fallback sulla minima',
    criticalLevelOf(item({ criticalThreshold: undefined, minThreshold: 4 })) === 4
  );

  check(
    'le due allerte non si sovrappongono',
    getStockStatus(item({ currentQuantity: 4, minThreshold: 5, criticalThreshold: 2 })).status ===
      'quasi_finito'
  );

  const urgent = getStockStatus(item({ currentQuantity: 0 }));
  const normal = getStockStatus(item({ currentQuantity: 100 }));
  check('l\'urgenza dei numeri è coerente', urgent.urgency === 0 && normal.urgency === 2);
}

// ═══════════════════════════════════════════════════════════════════
console.log('\n── Magazzino: lista ordini al fornitore ──');
// ═══════════════════════════════════════════════════════════════════
{
  const items: InventoryItem[] = [
    item({ id: '1', name: 'Farina', currentQuantity: 0, minThreshold: 10, orderQuantity: 20, supplier: 'Molino' }),
    item({ id: '2', name: 'Olio', currentQuantity: 2, minThreshold: 5, supplier: 'Molino' }),
    item({ id: '3', name: 'Birra', currentQuantity: 1, minThreshold: 6, orderQuantity: 24, supplier: 'Bevande' }),
    item({ id: '4', name: 'Pane', currentQuantity: 50, minThreshold: 5, supplier: 'Forno' }),
  ];

  const need = itemsNeedingOrder(items);
  check('solo 3 prodotti da riordinare', need.length === 3, need.map((i) => i.name));
  check(
    'i prodotti esauriti vengono per primi',
    need.slice(0, 2).every((i) => getStockStatus(i).status === 'esaurito'),
    need.map((i) => i.name)
  );
  check(
    "l'in esaurimento viene dopo gli esauriti",
    need[2].name === 'Olio',
    need.map((i) => i.name)
  );

  const groups = buildOrderList(items);
  check(
    'raggruppati per fornitore (solo chi ha da ordinare)',
    groups.length === 2,
    groups.map((g) => g.supplier)
  );
  const molino = groups.find((g) => g.supplier === 'Molino');
  check('il fornitore "Molino" ha 2 righe', molino?.lines.length === 2, molino);
  check(
    'quantità suggerita = orderQuantity',
    molino?.lines.find((l) => l.item.name === 'Farina')?.suggested === 20,
    molino?.lines
  );
  check(
    'senza orderQuantity → riempie fino al doppio della minima',
    molino?.lines.find((l) => l.item.name === 'Olio')?.suggested === 8,
    molino?.lines
  );
  check(
    'il prodotto in giacenza non finisce nella lista',
    !groups.some((g) => g.lines.some((l) => l.item.name === 'Pane')),
    groups
  );

  const withCost = buildOrderList([
    item({ id: 'c', currentQuantity: 0, minThreshold: 2, orderQuantity: 10, costPrice: 1.5, supplier: 'X' }),
  ]);
  check('costo stimato della lista', withCost[0].estimatedCost === 15, withCost[0]);
}

// ═══════════════════════════════════════════════════════════════════
console.log('\n── Magazzino: riepilogo ──');
// ═══════════════════════════════════════════════════════════════════
{
  const items = [
    item({ id: '1', currentQuantity: 10, costPrice: 2 }),
    item({ id: '2', currentQuantity: 1, minThreshold: 5, criticalThreshold: 1, costPrice: 4 }),
    item({ id: '3', currentQuantity: 0, minThreshold: 5, criticalThreshold: 1, costPrice: 6 }),
  ];
  const s = summarizeStock(items);
  check('3 articoli', s.total === 3, s);
  check('nessuno in esaurimento (2 sono esauriti)', s.low === 0, s);
  check('2 esauriti', s.out === 2, s);
  check('valore di magazzino', s.value === 10 * 2 + 1 * 4 + 0 * 6, s);
}

// ═══════════════════════════════════════════════════════════════════
console.log('\n── Divisione per articoli ──');
// ═══════════════════════════════════════════════════════════════════
{
  const items = [
    { id: 'i1', price: 10, quantity: 1 },
    { id: 'i2', price: 5, quantity: 2 },
    { id: 'i3', price: 20, quantity: 1 },
  ];
  const assigns = { i1: 0, i2: 0, i3: 1 };

  const q = splitByItems(items, assigns, 2);
  check('persona 1 → 10 + 5×2 = 20', q[0] === 20, q);
  check('persona 2 → 20', q[1] === 20, q);
  check('la somma delle quote = totale', round2(q.reduce((a, b) => a + b, 0)) === 40, q);

  const un = unassignedAmount(items, { i1: 0 });
  check('non assegnati = 5×2 + 20 = 30', un === 30, un);

  const none = unassignedAmount(items, {});
  check('senza assegnazioni tutto è non assegnato', none === 40, none);

  const over = splitByItems(items, { i1: 9 }, 2);
  check('indice persona fuori range → ignorato', over[0] === 0 && over[1] === 0, over);
}

// ═══════════════════════════════════════════════════════════════════
console.log('\n── Divisione equa fino a 100 persone ──');
// ═══════════════════════════════════════════════════════════════════
{
  const q = splitEqualRemainder(100, 3);
  check('100 € in 3 → 33.34 + 33.33 + 33.33', round2(q.reduce((a, b) => a + b, 0)) === 100, q);
  check('nessuna quota perde un centesimo', q.every((v) => v > 0), q);

  const q100 = splitEqualRemainder(100, 100);
  check('100 € in 100 → 1 € a testa', q100.length === 100 && q100.every((v) => v === 1), q100.slice(0, 3));

  const q101 = splitEqualRemainder(100, 7);
  check('100 € in 7 → somma esatta', round2(q101.reduce((a, b) => a + b, 0)) === 100, q101);

  const qOdd = splitEqualRemainder(0.05, 3);
  check('0.05 € in 3 → nessun centesimo perso', round2(qOdd.reduce((a, b) => a + b, 0)) === 0.05, qOdd);

  const big = splitEqualRemainder(1234.56, 100);
  check('1.234,56 € in 100 → somma esatta', round2(big.reduce((a, b) => a + b, 0)) === 1234.56, big);
  check('tutte le quote sono >= 0', big.every((v) => v >= 0), big.slice(0, 5));
}

// ═══════════════════════════════════════════════════════════════════
console.log('\n── Prestazioni: 100 persone + molti articoli ──');
// ═══════════════════════════════════════════════════════════════════
{
  const t0 = Date.now();
  const people = 100;
  const orders: OrderItem[] = Array.from({ length: 200 }, (_, k) => ({
    id: `o${k}`,
    name: `Prodotto ${k}`,
    price: (k % 20) + 1,
    quantity: 1 + (k % 3),
    destination: 'cucina' as const,
    status: 'ordinato' as const,
    addedAt: '12:00',
  }));
  const assigns: Record<string, number> = {};
  orders.forEach((o, k) => (assigns[o.id] = k % people));

  const q = splitByItems(orders, assigns, people);
  const un = unassignedAmount(orders, assigns);
  const dt = Date.now() - t0;

  check('100 quote calcolate', q.length === 100, q.length);
  check('nessun articolo non assegnato', un === 0, un);
  check(
    'somma quote = totale ordini',
    round2(q.reduce((a, b) => a + b, 0)) ===
      round2(orders.reduce((s, o) => s + o.price * o.quantity, 0)),
    q.slice(0, 3)
  );
  check(`calcolo in meno di 200 ms (${dt} ms)`, dt < 200, dt);
}

// ═══════════════════════════════════════════════════════════════════
console.log(`\n${failed === 0 ? '✅' : '❌'}  ${passed} test superati, ${failed} falliti\n`);
if (failed > 0) process.exit(1);
