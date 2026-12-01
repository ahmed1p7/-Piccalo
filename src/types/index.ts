export type UserRole =
  | 'admin'
  | 'cameriere'
  | 'cucina'
  | 'bar_cucina'
  | 'cassiere'
  | 'personalizzato';

export interface UserPermissions {
  canAccessCassa: boolean;
  canAccessMagazzino: boolean;
  canAccessBar: boolean;
  canAccessCucina: boolean;
  canAccessTavoli: boolean;
  canManageUsers: boolean;
  canManageBackup: boolean;
  canViewReports: boolean;
}

export interface UserAccount {
  id: string;
  username: string;
  displayName: string;
  pin: string; // 4-digit PIN
  role: UserRole;
  permissions: UserPermissions;
  avatarColor: string;
}

export type ItemType = 'materiale' | 'prodotto';
export type ItemCategory = 'cibo' | 'bevande' | 'pulizia' | 'packaging' | 'altro';

/**
 * 🏪 Magazzino di appartenenza.
 *
 * Dal 1.7.0 ogni prodotto sta in UNO dei due magazzini:
 *   • 'bar'    → dispense del bar (bevande, caffè, gelati, birre…)
 *   • 'cucina' → dispensa della cucina (materie prime, ingredienti, packaging)
 * I due magazzini hanno prodotti e quantità SEPARATI.
 */
export type Depot = 'bar' | 'cucina';

export const DEPOT_LABEL: Record<Depot, string> = {
  bar: 'Magazzino Bar',
  cucina: 'Magazzino Cucina',
};

export const DEPOT_SHORT: Record<Depot, string> = {
  bar: 'Bar',
  cucina: 'Cucina',
};

/** 🔔 Stato della scorta: due livelli di allerta (sotto soglia / esaurito) */
export type StockStatus = 'ok' | 'quasi_finito' | 'esaurito';

export interface InventoryItem {
  id: string;
  name: string;
  type: ItemType; // 'materiale' (raw materials) or 'prodotto' (finished goods/drinks)
  category: ItemCategory;
  /** 🏪 a quale magazzino appartiene (bar / cucina) */
  depot: Depot;
  currentQuantity: number;
  /** 🔔 1° livello di allerta: sotto questa quantità il prodotto è "in esaurimento" */
  minThreshold: number;
  /** 🔔 2° livello di allerta: sotto (o a) questa quantità il prodotto è "esaurito".
   *  Se assente si usa minThreshold (0 = esaurito solo a quantità zero). */
  criticalThreshold?: number;
  /** 📦 quantità da ordinare di default (per la lista ordini al fornitore) */
  orderQuantity?: number;
  unit: string; // kg, lt, pz, conf, bt
  supplier: string; // Fornitore
  expirationDate?: string; // YYYY-MM-DD
  notes?: string;
  costPrice?: number; // Costo fornitore in €
  sellPrice?: number; // Prezzo vendita al pubblico in € (per prodotti)
  lastModifiedBy?: string;
  lastModifiedAt?: string;
}

export interface InventoryLog {
  id: string;
  itemId: string;
  itemName: string;
  changeType: 'carico' | 'scarico' | 'rettifica' | 'vendita';
  deltaQuantity: number;
  finalQuantity: number;
  userName: string;
  timestamp: string;
  reason?: string;
}

export type OrderItemDestination = 'cucina' | 'bar' | 'cassa';
export type OrderItemStatus = 'ordinato' | 'in_preparazione' | 'pronto' | 'servito';

export interface OrderItem {
  id: string;
  productId?: string;
  name: string;
  price: number;
  quantity: number;
  notes?: string;
  destination: OrderItemDestination;
  status: OrderItemStatus;
  addedAt: string;
  /** 🏷️ riga di sconto (prezzo negativo): fa parte del conto come le altre */
  isDiscount?: boolean;
}

export type TableStatus = 'libero' | 'occupato' | 'in_conto';

export interface RestaurantTable {
  id: string;
  number: number;
  name: string;
  status: TableStatus;
  seats: number;
  billAmount: number; // Importo totale da pagare per il tavolo (modificabile in qualsiasi momento)
  currentOrderItems?: OrderItem[];
  waiterName?: string;
  openedAt?: string;
  coversCount?: number;
  notes?: string;
  /** 🧾 pagamenti già registrati su questo tavolo (possono essere più di uno) */
  payments?: TablePayment[];
}

/**
 * 📦 Voce di catalogo (file importato dal PDF dei prodotti).
 *
 * `src/data/catalogo.generated.ts` viene generato da
 * `scripts/import-catalogo-pdf.py`: ogni prodotto del PDF diventa
 * una voce di catalogo, già assegnata al magazzino giusto (bar/cucina).
 */
export interface CatalogEntry {
  name: string;
  depot: Depot;
  category: ItemCategory;
  type: ItemType;
  unit: string;
  quantity: number;
  minThreshold: number;
  criticalThreshold: number;
  orderQuantity?: number;
  sellPrice?: number;
  costPrice?: number;
  supplier?: string;
  notes?: string;
}

export type PaymentMethod = 'contanti' | 'carta' | 'misto';

/**
 * 💳 Pagamento registrato su un tavolo.
 * Un tavolo può avere PIÙ pagamenti (anche con metodi diversi) finché
 * il totale non è copierto: questo permette di incassare una parte
 * con la carta e un'altra parte in contanti, anche a distanza di ore.
 */
export interface TablePayment {
  id: string;
  tableId: string;
  tableName: string;
  amount: number; // importo effettivamente incassato (senza contante ricevuto)
  method: 'contanti' | 'carta';
  cashGiven?: number; // contante consegnato dal cliente (solo 'contanti')
  changeGiven: number; // resto restituito
  cashierName: string;
  createdAt: string; // ISO
  note?: string;
  /** quota di una divisione del conto (se il pagamento proviene da uno split) */
  splitLabel?: string;
}

/**
 * 👥 Quota di un conto diviso.
 * `amountDue` è calcolato (uguale o proporzionale), `ratio` la percentuale
 * usata nel caso di divisione non equa.
 */
export interface PaymentSplitRecord {
  id: string;
  personLabel: string;
  amountDue: number;
  amountPaid: number;
  method: PaymentMethod;
  cashGiven?: number;
  cardPaid?: number;
  changeReturned: number;
  isPaid: boolean;
  assignedItems?: string[]; // IDs of order items assigned to this person
  /** 🧾 voce creata manualmente (es. "Anticipo 20 €") */
  customLabel?: string;
  /** percentuale (0-100) nel caso di divisione per quote */
  ratio?: number;
}

export interface Receipt {
  id: string;
  receiptNumber: string;
  date: string; // ISO string
  tableName?: string;
  coversCount: number;
  items: OrderItem[];
  totalAmount: number;
  paymentMethod: PaymentMethod;
  cashAmount: number;
  cardAmount: number;
  changeGiven: number;
  cashierName: string;
  splitDetails?: PaymentSplitRecord[];
  /** 🧾 dettaglio delle singole operazioni di pagamento (più metodi) */
  payments?: TablePayment[];
  notes?: string;
}

export interface RestaurantProfile {
  name: string;
  subTitle: string;
  address: string;
  pIva: string;
  phone: string;
  wifiSsid: string;
  wifiPassword?: string;
  tableCount: number;
  /**
   * 🏷️ Identificatore univoco del ristorante.
   *
   * Ogni ristorante ha il SUO spazio nel cloud (sea_pos/v2/restaurants/<rid>).
   * Prima della v1.6.0 il percorso era globale: i dati di un ristorante
   * si mescolavano con quelli di un altro (e con il seed demo) → perdita
   * dati agli aggiornamenti.
   */
  rid?: string;
}
