# 🌊 Sea POS 1.7.0 — conto a voci, due magazzini, cucina operativa, app semplificata

**Data:** 2026-11-29 · **Versione:** 1.7.0 (versionCode 10700) · **Firma:** la stessa di sempre → l'aggiornamento si installa sopra l'app esistente senza perdere dati

---

## 🧭 1. Cosa è cambiato in una frase

Il **conto non è più un numero**: è una **lista di voci** (piatti, consumi, sconti).
Da qui discendono tre vantaggi: si può dividere il conto **per articolo**, non
esistono più importi che "vanno fuori sincrono", e ogni prodotto venduto scala
davvero dal magazzino.

---

## 🧾 2. Cassa: il conto è una lista di voci

| Prima | Ora |
|---|---|
| "Importo totale" digitato a mano **+** voci: due numeri che potevano divergere | **un solo modello**: il conto = le voci |
| Le voci non venivano salvate sul tavolo | ogni voce è **salvata sul tavolo** e sincronizzata |
| Lo sconto spariva tra schermata e incasso | lo sconto diventa **una riga del conto** (negativa) |
| Il prodotto venduto non toccava le giacenze | **ogni vendita scala il magazzino** |
| I numeri di scontrino si ripetevano dopo "Azzera giornata" | numeri **monotoni** (mai più doppioni) |

Nuove voci di cassa:
- **Prodotti rapidi** dal magazzino con ricerca (1 tap = 1 riga)
- **Aggiungi importo libero** (con i pulsanti rapidi +5 / +10 / +20 / +50)
- **Sconto %** (0/5/10/15) applicato come riga: lo scontrino mostra lo sconto
- **Stampa Ultimo** per ristampare l'ultimo scontrino

---

## 👥 3. "Dividi il conto" — tre modalità, fino a 100 persone

| Modalità | A cosa serve |
|---|---|
| 👥 **Persone** | divisione equa (il centesimo eccedente va sulle prime quote) — da 2 a **100 persone** |
| 🧾 **Per articolo** | ogni piatto viene assegnato a una persona; gli articoli non assegnati restano visibili come "da assegnare" |
| 💶 **Importo** | incasso **parziale** di una cifra a piacere (es. un anticipo di 20 € su un conto da 80 €) |

In più:
- **metodo di pagamento per ogni persona** (contanti / carta), anche per un gruppo;
- **"Paga per conto di N persone"**: un solo pagamento per più quote;
- **"Restano da incassare"** sempre in evidenza: il conto è chiuso solo quando
  il saldo arriva a zero (più pagamenti con metodi diversi sullo stesso tavolo);
- **resto** calcolato esatto, anche con molte quote;
- la lista non si "freeza" quando cambia il saldo: le quote già saldate restano.

> ⚡ Con 100 persone e 200 articoli il calcolo richiede **~1 ms**: le liste sono
> componenti `memo` e i calcoli sono in `useMemo`.

---

## 🏪 4. Magazzino: due magazzini separati, allerte a due livelli, lista ordini

### Due magazzini, due prodotti, due quantità
- **Magazzino Bar**: caffè, birre, vini, bibite, gelati, articoli del bar
- **Magazzino Cucina**: materie prime, ingredienti, packaging, pulizia
- Ogni prodotto ha il suo `depot` (migrazione automatica per i prodotti già esistenti)
- Nel Magazzino un interruttore **Bar | Cucina** cambia lista, statistiche, ricerca,
  filtri, lista ordini e inventario fisico

### Allerte a due livelli (colore + icona)
| Livello | Quando | Colore | Etichetta |
|---|---|---|---|
| 1° | quantità ≤ soglia minima | 🟠 giallo | **In esaurimento** |
| 2° | quantità ≤ soglia critica (o 0) | 🔴 rosso | **Esaurito** |

Ogni articolo ha: **soglia minima**, **soglia critica**, **quantità da ordinare**
e **fornitore**. Due banner separati (uno rosso per gli esauriti, uno giallo per
quelli in esaurimento) con collegamento diretto alla lista ordini.

### 📋 Lista ordini al fornitore
- raggruppata **per fornitore**, con quantità suggerita (quella da ordinare o
  il riempimento fino al doppio della soglia minima) e costo stimato;
- quantità modificabile con il stepper −/+;
- **"Copia lista ordini"** → testo pronto da incollare su WhatsApp/email;
- vista separata per Bar e Cucina.

### 📥 Importo del catalogo prodotti (dal PDF)
`scripts/import-catalogo-pdf.py` legge il PDF dei prodotti, riconosce nome,
quantità, unità e prezzo, **assegna ogni prodotto al magazzino giusto** (bar o
cucina) e genera `src/data/catalogo.generated.ts`.
Nel Magazzino il pulsante **"Importa catalogo"** aggiunge i prodotti **senza
cancellare** quelli già presenti.

---

## 🍳 5. Cucina: lavagna ordini + dispensa veloce

Prima la schermata Cucina **duplicava** il magazzino (stessi articoli, altri
bottoni, altra lingua). Ora fa solo le due cose che servono in cucina:

1. **🧾 Ordini da preparare**: le voci destinate alla cucina, raggruppate per
   tavolo, con gli stati **Ordinato → In preparazione → Pronto → Servito**
   (un tap per avanzare).
2. **📦 Dispensa cucina**: consumo rapido con pulsanti grandi (−1 / −5 / +5).

La gestione completa del magazzino resta in una sola schermata.

---

## 🏠 6. Navigazione semplificata

- Barra mobile: **Home · Tavoli · Cassa · Magazzino · Altro** (il foglio "Altro"
  apre Cucina, Report, Personale, Impostazioni).
- **Home** semplificata: 4 azioni grandi, KPI compatti, un solo banner allerta,
  conti aperti + ultimi scontrini. Spariti i pulsanti duplicati.
- **Tavoli**: 3 azioni per card (Incassa · Prodotti · Importo) + menu "⋯" per
  il resto (prima erano 7 bersagli per card).
- **Impostazioni**: "Azzera giornata" e "Ripristino di fabbrica" (che non era
  raggiungibile da nessuna parte) sono ora in una sezione chiara.
- Badge rosso sul Magazzino con il numero di articoli da riordinare.

---

## 🛡️ 7. Protezione dei dati (dal 1.6.0) — sempre attiva

- ogni ristorante ha il **proprio spazio cloud** (`sea_pos/v2/restaurants/<rid>`);
- copia di sicurezza locale automatica + "Salva copia" / "Ripristina";
- i valori vuoti **non** cancellano mai i dati reali di un altro telefono;
- i dati demo vengono ignorati (e si possono pulire con un tasto).

> 🧹 In questa versione è stato anche ripulito il cloud di produzione da dati di
> prova (articoli, scontrini e tavoli fittizi generati durante i test).

---

## 🧪 8. Test

| Suite | Risultato |
|---|---|
| `tests/stock-split.test.ts` (nuovo: magazzino, allerte, lista ordini, divisione per articoli, 100 persone) | **48/48** ✅ |
| `tests/tests_smoke_all_screens.py` (tutte le schermate, 390 px) | **15/15** ✅ |
| `tests/tests_split_bill.py` (divisione del conto) | **16/16** ✅ |
| `tests/tests_cassa_flow.py` (cassa, sconti, conti divisi) | **31/31** ✅ |
| `tests/tests_full_flow.py` (flusso completo) | ✅ |
| `tests/tests_adoption.py` (due telefoni, adozione dati) | ✅ |
| `tests/tests_sync_isolation.py` (isolamento tra ristoranti) | ✅ |
| `tests/cassa.test.ts`, `tests/merge.test.ts`, `tests/data-protection.test.ts`, `tests/realtime-db.test.ts` | ✅ |

> 🔒 I test E2E girano **sempre** sull'emulatore Firebase locale: uno script
> (`scripts/with-emulator.sh`) impedisce che una build di prova tocchi i dati
> reali del ristorante.

---

## 📲 9. Come si usa (le novità in pratica)

**Dividere il conto**
1. Tavolo → **Incassa** → **Dividi il conto**
2. scegli la modalità: **Persone** / **Per articolo** / **Importo**
3. per ogni persona: metodo (contanti/carta) e **Paga**
4. oppure spunta più persone → **Paga per conto di N persone**
5. in alto vedi sempre **Restano da incassare**: quando arriva a 0 il conto è chiuso

**Magazzino**
1. **Magazzino** → scegli **Bar** o **Cucina**
2. imposta su ogni articolo: soglia minima, soglia critica, quantità da ordinare
3. tab **Ordini** → la lista per fornitore, pronta da copiare
4. tab **Inventario fisico** → conta tutto con una passata

**Cucina**
1. **Cucina** → gli ordini da preparare, per tavolo
2. tocca lo stato per avanzare: Ordinato → In preparazione → Pronto → Servito
3. in basso la dispensa: −1 / −5 / +5 per scalare gli ingredienti
