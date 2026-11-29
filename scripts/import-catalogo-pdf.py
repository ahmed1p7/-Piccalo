#!/usr/bin/env python3
"""
📥 Importatore del catalogo prodotti da PDF  (Sea POS 1.7.0)

Cosa fa:
  1. legge il PDF del ristorante (elenco prodotti);
  2. ricava nome, quantità, unità di misura e prezzo (quando presenti);
  3. classifica OGNI prodotto nel magazzino giusto:
        • "bar"    → bar, caffè, birre, vini, bibite, gelati, aperitivi…
        • "cucina" → materie prime, ingredienti, packaging, pulizia…
  4. genera due file pronti all'uso:
        • src/data/catalogo.generated.ts   (per l'app: "Importa catalogo")
        • src/data/catalogo.generated.json  (per la revisione umana)

Uso:
    python3 scripts/import-catalogo-pdf.py prodotti.pdf
    python3 scripts/import-catalogo-pdf.py prodotti.pdf --depot bar   # forza il magazzino
    python3 scripts/import-catalogo-pdf.py prodotti.pdf --dry-run    # solo anteprima

NOTE: nessuna quantità viene inventata. Se il PDF non contiene quantità,
      il prodotto entra con quantità 0 e soglia minima 1 (l'utente la
      corregge poi dal Magazzino).
"""

from __future__ import annotations

import argparse
import datetime
import json
import re
import sys
from pathlib import Path

# ────────────────────────────────────────────────────────────────────
# 🔑 Lessico: decide in quale magazzino finisce il prodotto
#    (ricerca a confine di parola: "latte" NON deve stare in "fiordilatte")
# ────────────────────────────────────────────────────────────────────
BAR_KEYWORDS = [
    # caffè
    "caffè", "caffe", "espresso", "cappuccino", "cappuccino", "cacao",
    "cioccolat", "camomilla", "infuso", "the", "tè", "tisana",
    # birre
    "birra", "birre", "lager", "pilsner", "weiss", "ipa", "ale",
    # vini e superalcolici
    "vino", "vini", "rosso", "bianco", "rosato", "prosecco", "spumante",
    "chianti", "barbera", "nebbiolo", "franciacorta", "champagne",
    "gin", "vodka", "whisky", "whiskey", "rum", "tequila", "brandy",
    "grappa", "limoncello", "amaro", "aperitivo", "aperitivi", "spritz",
    "digestivo", "liquore", "sherry", "vermouth",
    # bibite
    "acqua", "frizzante", "liscia", "gassosa", "tonica", "cola", "coca",
    "fanta", "sprite", "aranciata", "limonata", "succo", "succhi",
    "energy", "isotonica", "red bull", "redbull", "spremuta",
    "gelato", "gelati", "sorbetto", "granita", "crema gelato",
    # dolci di bar
    "cornetto", "cappuccetto", "brioche", "muffin", "cookie", "merendina",
    "krapfen", "donut", "waffle",
    # accessori bar
    "bicchier", "tazzina", "zuccherin", "bustina", "cannucch",
    "torciglione", "guanti", "lemon", "straw", "porta", "raccogli",
]

CUCINA_KEYWORDS = [
    # materie prime
    "farina", "olio", "sale", "pepe", "zucchero", "uova", "uovo", "burro",
    "latte", "panna", "crema", "mozzarella", "formaggio", "parmigiano",
    "grana", "ricotta", "pecorino", "carne", "pollo", "manzo", "vitello",
    "maiale", "porco", "agnello", "prosciutto", "salsiccia", "pesce",
    "salmone", "tonno", "gambero", "calamaro", "sardina", "pasta", "riso",
    "couscous", "semola", "polenta", "pomodoro", "passata", "pesto",
    "salsa", "sugo", "brodo", "verdura", "carota", "cipolla", "aglio",
    "insalata", "patata", "patate", "zucchine", "melanzane", "peperoni",
    "funghi", "legumi", "ceci", "fagioli", "lenticchie", "spinaci",
    "zucchina", "zucca", "asparagi", "carciofi", "cavolfiore", "broccoli",
    # surgelati, conserve, condimenti
    "surgelat", "congelat", "sottoscritto", "sciroppo", "passato",
    "ketchup", "maionese", "senape", "aceto", "capperi", "olive",
    "spezie", "curry", "cannella", "noce moscata", "origano", "basilico",
    # dolci
    "tiramisù", "tiramisu", "panna cotta", "frolla", "colomba",
    "panettone", "pandoro", "fetta", "gelo",
    # packaging / servizio
    "piatto", "piatti", "vassoio", "vassoi", "posate", "cucchiaio",
    "forchetta", "coltello", "tovagliol", "salvagente", "coppetta",
    "contenitore", "sacchetto", "sacchetti", "borsa", "scatola", "scatole",
    "barattolo", "latta", "carta bollita", "rotolo", "film", "pellicola",
    "alluminio", "nastro", "etichett", "cannucchia", "cannucce",
    # pulizia
    "detergente", "sgrassatore", "ammoniaca", "candeggina", "saponetta",
    "spugna", "cuffie", "disinfettante", "alcol", "panno", "mochi",
    "secchio", "cestino", "lava", "lavastoviglie",
]

CATEGORY_MAP = {
    "bevande": "bevande", "bevanda": "bevande", "bibite": "bevande",
    "caffè": "bevande", "caffe": "bevande", "bar": "bevande",
    "vini": "bevande", "birre": "bevande", "gelati": "bevande",
    "dolci": "bevande", "liquori": "bevande", "superalcolici": "bevande",
    "cibo": "cibo", "alimentari": "cibo", "materie prime": "cibo",
    "cucina": "cibo", "dispensa": "cibo", "ortofrutta": "cibo",
    "carne": "cibo", "pesce": "cibo", "surgelati": "cibo",
    "forno": "cibo", "frutta": "cibo", "verdura": "cibo", "freschi": "cibo",
    "packaging": "packaging", "consumabili": "packaging",
    "servizio": "packaging", "posate": "packaging",
    "pulizia": "pulizia", "detergenti": "pulizia", "lavanderia": "pulizia",
    "altro": "altro", "varie": "altro",
}

BAR_CATEGORIES = {
    "bevande", "bevanda", "bibite", "caffè", "caffe", "bar", "vini",
    "birre", "gelati", "dolci", "drink", "liquori", "superalcolici",
    "caffetteria", "bar caffè",
}
CUCINA_CATEGORIES = {
    "cibo", "alimentari", "materie prime", "cucina", "dispensa",
    "ortofrutta", "carne", "pesce", "surgelati", "forno", "frutta",
    "verdura", "freschi",
}

UNITS = [
    "kg", "g", "lt", "l", "ml", "cl", "pz", "conf", "bt", "bott", "pack",
    "vaso", "cubi", "rotoli", "scozz", "bust", "sacch", "baratt", "fl",
    "vasetti", "kg.", "lt.",
]

SKIP_PATTERNS = [
    r"^\s*totale\b", r"^\s*subtotale\b", r"^\s*iva\b", r"^\s*prezzo\b",
    r"^\s*quantit", r"^\s*descrizione", r"^\s*articolo", r"^\s*codice",
    r"^\s*note\b", r"^\s*scadenza", r"^\s*fornitore", r"^\s*listino",
    r"^\s*pagina\s+\d", r"^\s*al?\s*$", r"^[-–—=_\s]+$", r"^\s*\d+\s*$",
    r"^\s*n\.? ?\d+\s*$", r"^\s*€?\s*$",
]

PRICE_ANY_RE = re.compile(r"(?:€\s*\d+(?:[.,]\d{1,2})?)|(?:\d+(?:[.,]\d{1,2})?\s*€)")
PRICE_TOKEN_RE = re.compile(r"€\s*(\d+(?:[.,]\d{1,2})?)|(\d+(?:[.,]\d{1,2})?)\s*€")
QUANTITY_RE = re.compile(
    r"(?:^|\s)(\d{1,4}(?:[.,]\d{1,2})?)\s*(" + "|".join(re.escape(u) for u in UNITS) + r")(?=\s|$)",
    re.IGNORECASE,
)
NUMBER_RE = re.compile(r"\d+(?:[.,]\d+)?")

BAR_RE = re.compile(
    r"\b(" + "|".join(re.escape(k) for k in BAR_KEYWORDS) + r")\b", re.IGNORECASE
)
CUCINA_RE = re.compile(
    r"\b(" + "|".join(re.escape(k) for k in CUCINA_KEYWORDS) + r")\b", re.IGNORECASE
)


def looks_like_header(line: str) -> bool:
    """Intestazione di categoria: breve, maiuscole, senza numeri."""
    s = line.strip()
    if not s or len(s) > 45:
        return False
    if NUMBER_RE.search(s):
        return False
    letters = [c for c in s if c.isalpha()]
    if not letters:
        return False
    uppercase_ratio = sum(1 for c in letters if c.isupper()) / len(letters)
    return uppercase_ratio > 0.6


def clean_name(line: str) -> str:
    s = re.sub(r"\s{2,}", " ", line.strip())
    s = re.sub(r"^[\s\-–—•*·.|]+", "", s)
    s = re.sub(r"[\s\-–—•*·.|]+$", "", s)
    # rimuove code finali rimasti (es. "conf 12", "18,00", "× 2")
    s = re.sub(
        r"\s*(?:" + "|".join(re.escape(u) for u in UNITS) + r")\s*\d+(?:[.,]\d+)?\s*$",
        "",
        s,
        flags=re.IGNORECASE,
    )
    s = re.sub(r"\s*[x×]\s*\d+(?:[.,]\d+)?\s*$", "", s)
    s = re.sub(r"\s+\d+(?:[.,]\d+)?\s*$", "", s)
    return s.strip(" \t|;,")


def extract_price(line: str) -> tuple[float | None, str]:
    """L'ultimo prezzo è il prezzo di vendita; il resto della riga resta."""
    matches = list(PRICE_TOKEN_RE.finditer(line))
    if not matches:
        return None, line
    m = matches[-1]
    raw = m.group(1) or m.group(2)
    try:
        price = float(raw.replace(",", "."))
    except (TypeError, ValueError):
        return None, line
    rest = line[: m.start()] + " " + line[m.end() :]
    return price, rest


def extract_quantity(text: str) -> tuple[float, str, str]:
    """Rimuove la PRIMA quantità+unità trovata. Ritorna (qty, unit, testo)."""
    m = QUANTITY_RE.search(text)
    if not m:
        return 0.0, "pz", text
    qty = float(m.group(1).replace(",", "."))
    unit = m.group(2).lower()
    rest = text[: m.start()] + " " + text[m.end() :]
    return qty, unit, rest


def classify(name: str, category: str | None) -> tuple[str, str]:
    """Restituisce (depot, category)."""
    cat = (category or "").strip().lower()

    if cat in CUCINA_CATEGORIES:
        return "cucina", CATEGORY_MAP.get(cat, "cibo")
    if cat in BAR_CATEGORIES:
        return "bar", CATEGORY_MAP.get(cat, "bevande")

    # la categoria ("CAFFÈ E BAR") contiene il nome di una sezione composta:
    # cerchiamo dentro la categoria per capire qual è il magazzino
    if cat:
        if CUCINA_RE.search(cat) and not BAR_RE.search(cat):
            return "cucina", "cibo"
        if BAR_RE.search(cat) and not CUCINA_RE.search(cat):
            return "bar", "bevande"

    if BAR_RE.search(name):
        return "bar", "bevande"
    if CUCINA_RE.search(name):
        return "cucina", "cibo"

    if cat and cat in CATEGORY_MAP:
        mapped = CATEGORY_MAP[cat]
        if mapped == "bevande":
            return "bar", mapped
        if mapped in ("cibo", "packaging"):
            return "cucina", mapped
        return "bar", mapped

    # nessuna parola chiave: di default in cucina, categoria "altro"
    return "cucina", "altro"


def make_row(name: str, category: str | None, qty: float, unit: str, price) -> dict:
    depot, cat = classify(name, category)
    return {
        "name": name,
        "depot": depot,
        "category": cat,
        "type": "prodotto" if cat == "bevande" else "materiale",
        "quantity": qty,
        "unit": unit,
        "sellPrice": price,
        "supplier": "",
        "minThreshold": 1,
        "criticalThreshold": 0,
        "section": category or "",
    }


def rows_from_tables(pdf) -> list[dict]:
    """Tabelle PDF (elenco con colonne): nome | quantità | prezzo."""
    rows: list[dict] = []
    seen: set[str] = set()

    for page in pdf.pages:
        for table in page.extract_tables() or []:
            for raw_row in table:
                cells = [(c or "").strip() for c in raw_row]
                cells = [c for c in cells if c]
                if not cells:
                    continue
                name = clean_name(cells[0])
                if not name or looks_like_header(name):
                    continue
                if any(re.match(p, name, re.IGNORECASE) for p in SKIP_PATTERNS):
                    continue
                if NUMBER_RE.fullmatch(name.replace(" ", "")):
                    continue
                key = name.lower()
                if key in seen:
                    continue
                seen.add(key)

                price = None
                qty = 0.0
                unit = "pz"
                for cell in cells[1:]:
                    p, _ = extract_price(cell)
                    if p is not None and price is None:
                        price = p
                        continue
                    q, u, _ = extract_quantity(cell)
                    if q > 0:
                        qty, unit = q, u
                rows.append(make_row(name, None, qty, unit, price))
    return rows


def rows_from_text(pdf) -> list[dict]:
    """Elenco testuale: una riga per prodotto, con intestazioni di sezione."""
    rows: list[dict] = []
    category: str | None = None
    seen: set[str] = set()

    for page in pdf.pages:
        text = page.extract_text() or ""
        for raw in text.splitlines():
            line = clean_name(raw)
            if not line:
                continue
            if any(re.match(p, line, re.IGNORECASE) for p in SKIP_PATTERNS):
                continue
            if looks_like_header(line):
                category = line
                continue

            price, rest = extract_price(line)
            qty, unit, rest = extract_quantity(rest)
            name = clean_name(rest)
            if len(name) < 2 or len(name) > 80:
                continue
            if NUMBER_RE.fullmatch(name.replace(" ", "")):
                continue
            key = name.lower()
            if key in seen:
                continue
            seen.add(key)
            rows.append(make_row(name, category, qty, unit, price))
    return rows


def parse_pdf(path: Path) -> list[dict]:
    import pdfplumber

    with pdfplumber.open(str(path)) as pdf:
        rows = rows_from_tables(pdf)
        if len(rows) < 3:
            rows = rows_from_text(pdf)
        else:
            # completa con il testo per i prodotti non presenti nelle tabelle
            existing = {r["name"].lower() for r in rows}
            for r in rows_from_text(pdf):
                if r["name"].lower() not in existing:
                    rows.append(r)
                    existing.add(r["name"].lower())
    return rows


def to_typescript(rows: list[dict], source: str) -> str:
    bar = [r for r in rows if r["depot"] == "bar"]
    cucina = [r for r in rows if r["depot"] == "cucina"]
    header = """/**
 * 📦 CATALOGO PRODOTTI GENERATO — NON MODIFICARE A MANO
 *
 * Generato da `scripts/import-catalogo-pdf.py` il {date}
 * Fonte: {source}
 *
 * • {n_bar} prodotti → Magazzino BAR
 * • {n_cucina} prodotti → Magazzino CUCINA
 *
 * Nel Magazzino: "Importa catalogo" aggiunge questi prodotti
 * (senza cancellare quelli già esistenti).
 */

import type {{ InventoryItem }} from '../types';

export interface CatalogEntry {{
  name: string;
  depot: 'bar' | 'cucina';
  category: 'cibo' | 'bevande' | 'pulizia' | 'packaging' | 'altro';
  type: 'materiale' | 'prodotto';
  unit: string;
  quantity: number;
  minThreshold: number;
  criticalThreshold: number;
  sellPrice?: number;
  supplier?: string;
}}

export const CATALOGO_GENERATO: CatalogEntry[] = [
""".format(
        date=datetime.date.today().isoformat(),
        source=source,
        n_bar=len(bar),
        n_cucina=len(cucina),
    )

    lines = []
    for r in rows:
        sell = (
            "  sellPrice: {0},".format(r["sellPrice"])
            if r.get("sellPrice") is not None
            else ""
        )
        lines.append(
            "  {{ name: {0}, depot: '{1}', category: '{2}', type: '{3}', "
            "unit: '{4}', quantity: {5}, minThreshold: {6}, criticalThreshold: {7}{8} }},".format(
                json.dumps(r["name"], ensure_ascii=False),
                r["depot"],
                r["category"],
                r["type"],
                r["unit"],
                r["quantity"],
                r["minThreshold"],
                r["criticalThreshold"],
                sell,
            )
        )
    return header + "\n".join(lines) + "\n];\n"


def main() -> int:
    ap = argparse.ArgumentParser(description="Importa il catalogo prodotti da PDF")
    ap.add_argument("pdf", help="percorso del PDF")
    ap.add_argument("--depot", choices=["bar", "cucina"], help="forza il magazzino")
    ap.add_argument("--dry-run", action="store_true", help="solo anteprima")
    ap.add_argument("--out", default=None, help="cartella di output")
    args = ap.parse_args()

    pdf_path = Path(args.pdf)
    if not pdf_path.exists():
        print(f"❌ File non trovato: {pdf_path}", file=sys.stderr)
        return 1

    rows = parse_pdf(pdf_path)
    if args.depot:
        for r in rows:
            r["depot"] = args.depot

    if not rows:
        print("⚠️  Nessun prodotto riconosciuto nel PDF.", file=sys.stderr)
        return 2

    bar = [r for r in rows if r["depot"] == "bar"]
    cucina = [r for r in rows if r["depot"] == "cucina"]
    print(f"📄 Prodotti trovati: {len(rows)}  (bar {len(bar)} · cucina {len(cucina)})")
    for r in rows:
        price = f" · vendita {r['sellPrice']:.2f} €" if r.get("sellPrice") else ""
        print(f"   · [{r['depot']:6}] {r['name']}  ({r['category']}, {r['unit']}){price}")

    if args.dry_run:
        print("\n🧪 --dry-run: nessun file scritto.")
        return 0

    repo = Path(__file__).resolve().parent.parent
    out_dir = Path(args.out) if args.out else repo / "src" / "data"
    out_dir.mkdir(parents=True, exist_ok=True)

    ts_path = out_dir / "catalogo.generated.ts"
    ts_path.write_text(to_typescript(rows, pdf_path.name), encoding="utf-8")

    json_path = out_dir / "catalogo.generated.json"
    json_path.write_text(
        json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    print(f"\n✅ scritto: {ts_path}")
    print(f"✅ scritto: {json_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
