#!/usr/bin/env python3
"""
🧹 Pulizia del cloud di produzione (Sea POS)

Riallinea lo spazio v2 del ristorante con i dati REALI del legacy
(`sea_pos/shared_state`), eliminando tutto ciò che è stato generato
dai test (scontrini, tavoli, articoli, movimenti e dispositivi fittizi).

Uso:
    python3 scripts/clean-cloud.py --dry-run
    python3 scripts/clean-cloud.py --apply
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.request

BASE = "https://sea-restaurant-default-rtdb.europe-west1.firebasedatabase.app"
RID = "r_l3djwv2bbi"


def get(path: str):
    with urllib.request.urlopen(f"{BASE}/{path}", timeout=30) as r:
        return json.loads(r.read().decode())


def put(path: str, payload):
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        f"{BASE}/{path}",
        data=data,
        method="PUT",
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.status


def depot_for(item: dict) -> str:
    if item.get("depot") in ("bar", "cucina"):
        return item["depot"]
    cat = item.get("category")
    if cat == "bevande":
        return "bar"
    if cat in ("cibo", "packaging"):
        return "cucina"
    return "bar"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true", help="scrive davvero")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    legacy = get("sea_pos/shared_state.json")
    lcols = legacy.get("collections", {})
    v2 = get("sea_pos/v2/restaurants/%s.json" % RID)
    vcols = v2.get("collections", {})

    def data_of(cols, name):
        node = cols.get(name) or {}
        d = node.get("data")
        return d if isinstance(d, list) else []

    clean = {
        "inventory": [],
        "inventoryLogs": data_of(lcols, "inventoryLogs"),
        "receipts": data_of(lcols, "receipts"),
        "tables": data_of(lcols, "tables"),
        "users": data_of(lcols, "users"),
        "profile": (lcols.get("profile") or {}).get("data") or {},
    }

    # magazzino: dati legacy + migrazione "depot"
    for it in data_of(lcols, "inventory"):
        item = dict(it)
        item["depot"] = depot_for(item)
        item.setdefault("minThreshold", 0)
        item.setdefault("criticalThreshold", 0)
        clean["inventory"].append(item)

    print("── dati REALI (da legacy shared_state) ──")
    for k, v in clean.items():
        size = len(v) if isinstance(v, list) else "oggetto"
        print(f"   {k}: {size}")

    print("\n── dati ATTUALI in v2 (da ripulire) ──")
    for k, v in vcols.items():
        d = v.get("data")
        print(f"   {k}: {len(d) if isinstance(d, list) else 'oggetto'}")
    print(f"   devices: {len(v2.get('devices') or {})}")

    if not args.apply:
        print("\n🧪 dry-run: nessuna scrittura eseguita (usa --apply).")
        return 0

    now = int(time.time() * 1000)
    for name, data in clean.items():
        put(
            f"sea_pos/v2/restaurants/{RID}/collections/{name}.json",
            {"data": data, "updatedAt": now, "deviceId": "cleanup-script"},
        )
        print(f"   ✅ {name} riscritto ({len(data) if isinstance(data, list) else 'oggetto'})")

    # elimina i dispositivi fittizi (quelli non Android, creati dai browser di test)
    devices = v2.get("devices") or {}
    keep = {
        k: v
        for k, v in devices.items()
        if (v.get("platform") or "").lower() == "android"
    }
    put(f"sea_pos/v2/restaurants/{RID}/devices.json", keep)
    print(f"   ✅ devices ripuliti: {len(devices)} → {len(keep)}")

    print("\n✅ pulizia completata.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
