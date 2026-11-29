/**
 * 📦 CATALOGO PRODOTTI — generato da `scripts/import-catalogo-pdf.py`
 *
 * ⚠️  NON MODIFICARE A MANO: il file viene riscritto ogni volta che
 *     si importa il PDF dei prodotti del ristorante.
 *
 * Stato attuale: contiene i soli prodotti già presenti nel magazzino
 * del ristorante. Appena il PDF ufficiale viene importato, questo file
 * conterrà l'elenco completo (bar + cucina).
 *
 * Nel Magazzino → "Importa catalogo" questi prodotti vengono aggiunti
 * senza cancellare quelli già esistenti.
 */

import type { CatalogEntry } from '../types';

export const CATALOGO_GENERATO: CatalogEntry[] = [
  {
    name: 'Pomodoro pelato',
    depot: 'cucina',
    category: 'cibo',
    type: 'materiale',
    unit: 'conf',
    quantity: 9,
    minThreshold: 2,
    criticalThreshold: 0,
    supplier: 'Marzo',
  },
  {
    name: 'ZUCCHERO',
    depot: 'cucina',
    category: 'cibo',
    type: 'materiale',
    unit: 'kg',
    quantity: 12,
    minThreshold: 3,
    criticalThreshold: 0,
    supplier: 'Marzo',
  },
];
