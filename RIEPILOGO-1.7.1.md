# 📦 Sea POS 1.7.1 — catalogo prodotti dal foglio fornitori

**Data:** 2026-12-01 · **Versione:** 1.7.1 (versionCode 10701) · **Firma:** la stessa di sempre → l'aggiornamento si installa sopra l'app esistente senza perdere dati

Aggiornamento minimo su 1.7.0: porta dentro **tutti i prodotti del ristorante**,
presi dal *Foglio ordini fornitori*, già divisi fra **magazzino bar** e
**magazzino cucina** e già collegati al loro **fornitore**.

---

## 📄 Cosa è stato importato

| | |
|---|---|
| File di partenza | `Foglio ordini fornitori - Trattoria.pdf` |
| Prodotti estratti | **202** |
| → Magazzino **BAR** | **66** (vini, birre, superalcolici, caffè, bibite, acqua, gelati) |
| → Magazzino **CUCINA** | **136** (materie prime, surgelati, carne, formaggi, confezioni, pulizia) |
| Fornitori riconosciuti | 14 (MARZO SRL, CDP IMPORT, BINDI - Mondo Freezer, MACELLERIA DA VITO, BEVERAGE ADRIATICA, CEREALIA, CIRIMANNU, GEL GROSS, LA FONTE, MARTI FRANCESCO, FIORILLO, PAUSA CAFFE, MONOCENTER, ANDREA MACELLERIA) |

### Cosa è stato letto da ogni riga del foglio
| Colonna del foglio | Campo nell'app |
|---|---|
| **FORNITORE** | `supplier` (compare nei gruppi della lista ordini) |
| **PRODOTTO** | `name` |
| **UNITÀ** | `unit` (pz, kg, lt, conf, bott, cartoni, taniche) |
| **ORDINE ABITUALE** | `orderQuantity` → **quantità che si ordina di solito** (usata dalla lista ordini) |
| **NOTE** | `notes` |
| (magazzino) | assegnato a **bar** o **cucina** in base a fornitore e prodotto |

Le quantità di partenza sono quelle dell'**ordine abituale**: il magazzino parte
così, poi **Inventario fisico** allinea ogni giacenza alla scorta reale con una
passata. I 50 prodotti senza quantità abituale sono marcati
*"Quantità da verificare (primo inventario)"*.

---

## 🔧 Come è stato fatto

`scripts/import-foglio-fornitori.py` legge il PDF con la **struttura reale
della tabella** (`pdfplumber.find_tables`): i nomi prodotto lunghi vanno a capo
e vengono uniti correttamente, cosa che non succede con il testo "incolonnato"
(sarebbero stati mescolati prodotti diversi).

Il magazzino di appartenenza è deciso con un dizionario di parole chiave
costruito sui **nomi reali** del foglio, con regole che rispettano il
significato delle parole (per esempio `PELLICOLA` non viene scambiata per
`COLA`, `GINEPRO` non per `GIN`, e i vini si riconoscono dai marcatori
`VINO / IGP / DOC / FEUDI…` invece che dal solo colore).

Il file generato è `src/data/catalogo.generated.ts` (+ `.json` per la revisione):
per rigenerarlo dopo un nuovo foglio basta rieseguire lo script.

---

## 📲 Come si usa nel telefono

1. **Magazzino** → pulsante **Importa catalogo** (icona ⬇️ vicino a «Nuovo Articolo»).
2. Messaggio: «✅ N prodotti importati (66 bar · 136 cucina)».
3. Vai nella scheda **Inventario fisico** per allineare le giacenze reali.
4. La scheda **Ordini** mostra già i prodotti sotto soglia **raggruppati per
   fornitore** con la quantità abituale già suggerita: si copia e si manda.

> I prodotti già presenti **non vengono sovrascritti**: l'import aggiunge solo
> quelli nuovi, quindi si può ripetere senza perdere le giacenze registrate.

---

## 🧪 Test

- `tests/stock-split.test.ts` → **48/48** ✅ (logica magazzino, allerte, lista ordini)
- `tests/tests_smoke_all_screens.py` → **15/15** ✅
- `tests/tests_split_bill.py` → **16/16** ✅
- `tests/tests_cassa_flow.py` → **31/31** ✅
- typecheck `npx tsc --noEmit` → 0 errori ✅
