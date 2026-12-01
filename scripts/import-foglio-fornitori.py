#!/usr/bin/env python3
"""
📥 Importatore del «Foglio ordini fornitori» (PDF) → catalogo Sea POS

Il foglio del fornitore è una tabella con 6 colonne:
    FORNITORE | PRODOTTO | UNITÀ | ORDINE ABITUALE | DA ORDINARE | NOTE

Script:
  1. estrae le righe con la struttura reale della tabella (pdfplumber
     find_tables: i nomi prodotto lunghi vanno a capo e vengono uniti
     correttamente, cosa che non succede con il testo "incolonnato");
  2. ricava per ogni prodotto: fornitore, nome, unità di misura, nota e la
     quantità d'ORDINE ABITUALE (cioè quanto si ordina di solito);
  3. decide in quale MAGAZZINO metterlo (bar / cucina) e in che categoria;
  4. genera:
       src/data/catalogo.generated.ts   (usato dall'app)
       src/data/catalogo.generato.json  (per la revisione umana)

Uso:
    python3 scripts/import-foglio-fornitori.py "percorso/foglio.pdf" --dry-run
    python3 scripts/import-foglio-fornitori.py "percorso/foglio.pdf"
"""

from __future__ import annotations

import argparse
import datetime
import json
import re
import sys
from pathlib import Path

import pdfplumber

# ────────────────────────────────────────────────────────────────────
# 🏪 Assegnazione al magazzino (bar / cucina)
#    Parole chiave prese dai nomi REALI del foglio.
# ────────────────────────────────────────────────────────────────────
BAR_WORDS = [
    # caffè e bar
    "CAFFE", "ESPRESSO", "CAPPUCCIN", "CAPSULE", "ALBUME", "TUORLO", "CAFFETINA",
    "THE ", "MOKA", "MACCHINETTA", "ALBERELLO",
    # alcolici
    "VINO", "PROSECCO", "SPUMANT", "CHIANTI",     "SFUSO", "PASSITO", "GIN ", "VODKA", "WHISKY", "RUM", "TEQUILA", "BRANDY",
    "GRAPPA", " AMARO", "APERITIVO", "SPRITZ", "CAMPARI", "MARTINI", "LIQUORE",
    "MIRTO", "CREMA", "VERMENTINA", "VERMENTINO", "GRECHTTO", "MOSCATO",
    "PROSECCO",
    # birre
    "BIRRA", "LAGER", "PILSEN", "WEISS", "MORETTI", "MENABREA", "PERONI",
    # bibite e acqua
    "COCA", "COLA", "FANTA", "SPRITE", "ARANCIATA", "LIMONATA", "SUCCO",
    "BEVERAGE", "ENERGY", "TONICA", "ACQUA", "GASSOSA", "FRIZZANTE", "SORGENTE",
    "NATURALE", "LISCI",
    # gelati e dolci da bar
    "GELATO", "GELATI", "GELATERIA", "PANZEROTTO", "TIRAMISU", "CREMA GELATO",
]

CUCINA_WORDS = [
    # ingredienti
    "FARINA", "OLIO", "SALE", "PEPE", "UOVA", "UOVO", "BURRO", "LATTE",
    "MOZZARELLA", "FORMAG", "PARMIGIAN", "GRANA", "RICOTTA", "PECORINO",
    "PROVOLONE", "CACIOTTA", "MASCARPONE", "STRACCHINO", "GORGONZOLA",
    "SALUMI", "GUANCIALE", "CARNE", "POLLO", "MANZO", "VITELLO", "MAIALE",
    "PORCO", "AGNELLO", "PROSCIUTTO", "SALSICCHIA", "MORTADELLA", "BRESAOLA",
    "SPECK", "CAPOCOLLO", "PANCETTA", "BRASATO", "ARROSTO",
    "PESCE", "SALMONE", "TONNO", "GAMBERO", "CALAMARO", "SARDINA", "ORATA",
    "MERLUZZO", "TROTA", "BRANZINO", "POLPO", "MOSCARDINO", "ACQUAELLA",
    "PASTA", "RISO", "SEMOLA", "COUSCOUS", "POLENTA", "GNOCCHI", "FOCACCIA",
    "PANE", "FARINATA", "TROCCOL", "SAGNE", "PAPPARDELLE", "TARALL",
    "POMODORO", "PASSATA", "PESTO", "SALSA", "SUGO", "BRODO", "FONDENTE",
    "VERDURA", "CAROTA", "CIPOLLA", "AGLIO", "INSALATA", "PATATA", "PATATE",
    "ZUCCHINE", "MELANZANE", "PEPERONI", "FUNGHI", "LEGUMI", "CECI", "FAGIOLI",
    "LENTICCHIE", "SPINACI", "ZUCCA", "ASPARAGI", "CARCIOFI", "CAVOLFIORE",
    "BROCCOLI", "CETRIOLO", "RAVANELLO", "SEDANO", "PORRO", "CAVOLO",
    "GERMOGLI", "CIPOLLOTTI", "SURGELAT", "CONGELAT", "IQF", "SCOVOLA",
    "SPIRALAT", "MERLUZ", "CHIPS", "CICORIEL", "MAZZAN", "POMODOR", "SOUFFLE", "PATATINE", "PAT.MAXI", "CROCCHETTE",
    "MAZZANCOLE", "FILETTI", "BISTECCHE", "POLPETTE", "TROCCOLI",
    # condimenti
    "ACETO", "KETCHUP", "MAIONESE", "SENAPE", "EXTRAVERGINE", "EXTRA VERGINE",
    "CAPPERI", "OLIVE", "SPEZIE", "CURRY", "CANNELLA", "ORIGANO", "BASILICO",
    "PEPE NERO", "MIRTO", "SALSA BARBECUE", "LECCINE", "DENOC.", "VANIGLIA",
    "LIEVITO", "BICARBONATO", "FECOLA", "MARGHERITA", "FRIARI", "MISO",
    "TONNATO", "MAIORANA", "ZUPPA", "CACAO", "ZUCCHERO",
]

PACKAGING_WORDS = [
    "PIATT", "VASOIO", "POSATE", "CUCCHIAIO", "FORCHETT", "COLTELLO",
    "TOVAGLIOL", "TOVAGLIETT", "SALVAGENTE", "COPPETTA", "CONTENITOR",
    "SACCHETT", "BORSA", "SCATOL", "BARRATTOL", "LATTA", "CARTA", "ALLUMINIO",
    "NASTRO", "ETICHETT", "PELLICOLA", "CANNUCCH", "CANNUCC", "GUANTI", "ROTOLON", "ROTOL",
    "LAVASTOVIGL", "TEGLIA", "SPUGNA", "SECCHIO", "BIDONE", "CUFFIE", "BUSTA",
]

PULIZIA_WORDS = [
    "DETERGENTE", "SGRASSATORE", "AMMONIACA", "CANDREGGINA", "SAPONETTA",
    "DISINFETTANTE", "LAVAPAVIMENT", "MOCHI", "SPAZZOLA", "CREMINA",
    "SAPONE", "IGIENIZZ", "CLORO", "DEODORANTE", "MULTIUSO",
]

# fornitori "da bar" / "da cucina" (per i fornitori misti si decide per prodotto)
BAR_SUPPLIERS = {
    "beverage adriatica",
    "cdp import",
    "cirimannu (vino sfuso)",
    "pausa caffe",
}
CUCINA_SUPPLIERS = {
    "macelleria da vito",
    "marti francesco",
    "andrea macelleria",
    "la fonte",
    "monocenter",
    "fiorillo",
    "cereal ia",
    "cereal ia ",
}


def repair_unit(token: str) -> str:
    """Ripara le unita' 'corrotte' dal PDF (es. '18kGgR' -> 'kg')."""
    if not token:
        return "pz"
    t = token.strip().lower().rstrip(".")
    for u in ("cartoni", "taniche", "conf", "bott", "kg", "lt", "pz"):
        if u in t:
            return u
    return "pz"


def parse_number(text):
    if not text:
        return None
    t = text.strip().replace(" ", "").replace(",", ".")
    if not re.fullmatch(r"\d+(\.\d+)?", t):
        return None
    v = float(t)
    return int(v) if v.is_integer() else v


def extract_rows(pdf):
    """Estrae (fornitore, prodotto, unita', ordine abituale, nota) dal foglio."""
    rows = []
    for page in pdf.pages:
        for table in page.find_tables():
            data = table.extract()
            if not data:
                continue
            header = " ".join((c or "") for c in data[0]).upper()
            if "PRODOTTO" not in header or "FORNITORE" not in header:
                continue  # pagine di istruzioni/riepilogo

            last_supplier = ""
            for raw in data[1:]:
                cells = [(c or "").strip() for c in raw]
                cells += [""] * (6 - len(cells))
                supplier, product, unit, usual, to_order, note = cells[:6]

                if supplier:
                    last_supplier = supplier
                if not product:
                    continue  # riga vuota (spazio per prodotti nuovi)
                if not supplier and not last_supplier:
                    continue

                rows.append(
                    {
                        "supplier": supplier or last_supplier,
                        "name": re.sub(r"\s{2,}", " ", product).strip(),
                        "unit": repair_unit(unit),
                        "orderQuantity": parse_number(usual) or parse_number(to_order),
                        "note": re.sub(r"\s{2,}", " ", note).strip(),
                    }
                )
    return rows


WINE_MARKERS = (
    "VINO", "IGP", "IGT", "DOC", "DOP", "PROSECCO", "CHORA", "FEUDI", "METIUSCO",
    "ALBAROSSA", "PALAMA", "CARPANO", "VERMOUTH", "CHIANTI", "SFUSO", "MOSCATO",
    "VERMENTIN", "GRAPPA", "MARTINI", "CANTI", "TENUTA", "CUVEE", "BRUNELLO",
)
COLOUR_WORDS = ("BIANCO", "ROSSO", "ROSATO", "CHARDONNAY")


def _match(text: str, words) -> bool:
    """True se una delle parole appare all'inizio di una parola (confine a sinistra)."""
    import re as _re
    if not words:
        return False
    pat = _re.compile(r"\b(?:" + "|".join(_re.escape(w) for w in words) + r")")
    return bool(pat.search(text))


def classify(name: str, supplier: str):
    """-> (depot, category, type)"""
    n = name.upper()
    s = (supplier or "").lower().strip()

    if s in BAR_SUPPLIERS:
        return "bar", "bevande", "prodotto"
    if s in CUCINA_SUPPLIERS:
        return "cucina", "cibo", "materiale"
    # gel gross: gelati → bar, ma i surgelati → cucina
    if s == "gel gross":
        if _match(n, ("PATATE", "GAMB", "PESC", "VERDURE", "FRITTI", "SURGELAT",
                      "CONGELAT", "CARNE", "COTTO", "SPIRALAT")):
            return "cucina", "cibo", "materiale"
        return "bar", "bevande", "prodotto"

    # fornitori "misti": decide sul prodotto.
    # 1) imballaggi / pulizia
    if _match(n, PACKAGING_WORDS):
        return "cucina", "packaging", "materiale"
    if _match(n, PULIZIA_WORDS):
        return "cucina", "pulizia", "materiale"
    # 2) vini (colori + indicatore di vino)
    if _match(n, COLOUR_WORDS) and _match(n, WINE_MARKERS):
        return "bar", "bevande", "prodotto"
    # 3) ingredienti di cucina (hanno la precedenza sulle parole generiche)
    if _match(n, CUCINA_WORDS):
        return "cucina", "cibo", "materiale"
    # 4) bar: bevande, caffe', alcolici, gelati
    if _match(n, BAR_WORDS):
        return "bar", "bevande", "prodotto"

    return "cucina", "altro", "materiale"


def build_entries(rows):
    entries = []
    seen = set()
    for r in rows:
        name = r["name"].strip()
        if len(name) < 2:
            continue
        key = name.lower()
        if key in seen:
            continue
        seen.add(key)

        depot, category, ptype = classify(name, r["supplier"])
        order_qty = r.get("orderQuantity") or 0

        entries.append(
            {
                "name": name,
                "depot": depot,
                "category": category,
                "type": ptype,
                "unit": r["unit"] or "pz",
                # la quantità d'ordine abituale è la giacenza di partenza:
                # si corregge con l'inventario fisico del Magazzino
                "quantity": order_qty,
                "minThreshold": max(1, round(order_qty * 0.25)) if order_qty else 1,
                "criticalThreshold": 0,
                "orderQuantity": order_qty or None,
                "supplier": r["supplier"] or "Da catalogare",
                # senza "ordine abituale" la giacenza è sconosciuta:
                # si segnala così il primo inventario fisico la allinea
                "notes": (r.get("note") or "")
                or ("" if order_qty else "Quantità da verificare (primo inventario)"),
            }
        )
    return entries


def to_typescript(entries, source: str) -> str:
    bar = [e for e in entries if e["depot"] == "bar"]
    cucina = [e for e in entries if e["depot"] == "cucina"]
    head = """/**
 * 📦 CATALOGO PRODOTTI GENERATO — NON MODIFICARE A MANO
 *
 * Generato da `scripts/import-foglio-fornitori.py` il {date}
 * Fonte: {source}
 *
 * • {n_bar} prodotti → Magazzino BAR
 * • {n_cucina} prodotti → Magazzino CUCINA
 *
 * "quantity" = quantità d'ORDINE ABITUALE (colonna "ORDINE ABITUALE" del
 * foglio): il magazzino parte con quella giacenza, poi si corregge con
 * l'inventario fisico.
 *
 * Nel Magazzino: "Importa catalogo" aggiunge questi prodotti
 * (senza cancellare quelli già esistenti).
 */

import type {{ CatalogEntry }} from '../types';

export const CATALOGO_GENERATO: CatalogEntry[] = [
""".format(
        date=datetime.date.today().isoformat(),
        source=source,
        n_bar=len(bar),
        n_cucina=len(cucina),
    )
    lines = []
    for e in entries:
        lines.append(
            "  {{ name: {0}, depot: '{1}', category: '{2}', type: '{3}', unit: '{4}', "
            "quantity: {5}, minThreshold: {6}, criticalThreshold: {7}, orderQuantity: {8}, "
            "supplier: {9}, notes: {10} }},".format(
                json.dumps(e["name"], ensure_ascii=False),
                e["depot"],
                e["category"],
                e["type"],
                e["unit"],
                e["quantity"],
                e["minThreshold"],
                e["criticalThreshold"],
                (str(e["orderQuantity"]) if e["orderQuantity"] is not None else "undefined"),
                json.dumps(e["supplier"], ensure_ascii=False),
                json.dumps(e["notes"], ensure_ascii=False),
            )
        )
    return head + "\n".join(lines) + "\n];\n"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--out", default=None)
    ap.add_argument("--only-bar", action="store_true")
    ap.add_argument("--only-cucina", action="store_true")
    args = ap.parse_args()

    path = Path(args.pdf)
    if not path.exists():
        print(f"❌ file non trovato: {path}", file=sys.stderr)
        return 1

    with pdfplumber.open(str(path)) as pdf:
        rows = extract_rows(pdf)
    entries = build_entries(rows)

    if args.only_bar:
        entries = [e for e in entries if e["depot"] == "bar"]
    if args.only_cucina:
        entries = [e for e in entries if e["depot"] == "cucina"]

    if not entries:
        print("⚠️ nessun prodotto trovato", file=sys.stderr)
        return 2

    bar = [e for e in entries if e["depot"] == "bar"]
    cucina = [e for e in entries if e["depot"] == "cucina"]
    print(f"📄 prodotti: {len(entries)}  (bar {len(bar)} · cucina {len(cucina)})")
    sup = {}
    for e in entries:
        sup[e["supplier"]] = sup.get(e["supplier"], 0) + 1
    print("\n👥 fornitori:")
    for k, v in sorted(sup.items(), key=lambda kv: -kv[1]):
        print(f"   {v:3d}  {k}")

    if args.dry_run:
        print("\n📋 anteprima:")
        for e in entries:
            print(f"   [{e['depot']:6}] {e['name'][:50]:50} {e['unit']:8} "
                  f"ord:{str(e['orderQuantity']):>4} · {e['supplier'][:24]}")
        print("\n🧪 --dry-run: nessun file scritto.")
        return 0

    repo = Path(__file__).resolve().parent.parent
    out_dir = Path(args.out) if args.out else repo / "src" / "data"
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "catalogo.generated.ts").write_text(
        to_typescript(entries, path.name), encoding="utf-8"
    )
    (out_dir / "catalogo.generated.json").write_text(
        json.dumps(entries, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"\n✅ scritto: {out_dir/'catalogo.generated.ts'}")
    print(f"✅ scritto: {out_dir/'catalogo.generated.json'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
