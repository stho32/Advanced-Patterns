#!/usr/bin/env bash
# Spielt Referenz, naive Lösung und je einen Mutanten pro Schutzmechanismus gegen die Proben (Node 20, echtes Chromium via Playwright).
# PLAYWRIGHT_PFAD: Verzeichnis eines vorhandenen playwright-core (Standard siehe fokus.test.mjs).
cd "$(dirname "$0")" || exit 1
echo "referenz (erwartet: grün)"; MUSTER_VARIANTE=referenz nice -n 10 node --test fokus.test.mjs 2>&1 | grep -E "^# (pass|fail)"
echo "naiv (erwartet: rot)";      MUSTER_VARIANTE=naiv nice -n 10 node --test fokus.test.mjs 2>&1 | grep -E "^# (pass|fail)"
for m in nativDisabled keineSendewache tabFrei erneutBlendetAus keinAnsichtsfokus keineFokusrettung keinFokusfallback \
         keinScrollSichtbar ohneScrollPadding scrollImmer tasteNichtVerbraucht verbrauchtNieZurueck zwischentasteSetztZurueck \
         regionVersteckt regionSpaeter kopfAusgeblendet; do
  rot=$(MUSTER_VARIANTE="mutant:$m" nice -n 10 timeout 120 node --test fokus.test.mjs 2>&1 | grep '^not ok' | sed -E 's/not ok [0-9]+ - ([A-Z][0-9]+).*/\1/' | tr '\n' ' ')
  echo "mutant $m -> rot: ${rot:-(keiner)}"
done
