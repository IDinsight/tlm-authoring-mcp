#!/usr/bin/env python3
"""
The 4 targeted remediation fiches round 3 missed get the remediation objectives (D31).

Round 3 (rule B) gave every « remédiation ciblée » the OA « L'enseignant(e) situe les difficultés des
élèves parmi les OA du palier N : … » and an OS left to the teacher. It found them by their OA, which
said « objectif de la remédiation » was missing. These 4 had been given the séance's own OA instead
(the three CI week-1 « Lecture L1 : Remédiation ciblée », and a CP « Écriture L2 » whose text says
« (remédiation ciblée) »), so round 3 passed them by. Only their identity changes; the body keeps the
letters and words the guide prints (Karimou, 2026-12-26).

    python3 apply-cible-oa-7.py <identities.json> <official-wording.json> <out-identities.json>

Runs after apply-toolbox-6.py (its identities.json is this script's input).
"""
import importlib.util
import json
import os
import sys

MISSED_BY_ROUND_3 = [
    "CI Pulaar-S01-J4-s026",
    "CI Seereer-S01-J4-s026",
    "CI Wolof-S01-J4-s026",
    "CP Pulaar-S11-J4-s029",
]


def load_round_3():
    """Round 3's own wording, so these 4 read exactly like the other targeted remediations."""
    here = os.path.dirname(os.path.abspath(__file__))
    path = os.path.join(here, "apply-review-rules-3.py")
    spec = importlib.util.spec_from_file_location("apply_review_rules_3", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main(identities_path, official_path, out_path):
    round_3 = load_round_3()
    identities = json.load(open(identities_path))
    official = json.load(open(official_path))

    for key in MISSED_BY_ROUND_3:
        identity = identities[key]
        palier_number = identity["palier"]["number"]
        identity["oa"] = round_3.remediation_oa(official, palier_number)
        identity["os"] = round_3.OS_BY_TEACHER
        print(key, "→ palier", palier_number)

    json.dump(identities, open(out_path, "w"), ensure_ascii=False)


if __name__ == "__main__":
    main(*sys.argv[1:4])
