#!/usr/bin/env bash
# Spielt Referenz, naive Lösung und je einen Mutanten pro Schutzmechanismus gegen die Tests (Node 20, keine Abhängigkeiten).
cd "$(dirname "$0")" || exit 1
echo "referenz (erwartet: grün)"; MUSTER_VARIANTE=referenz nice -n 10 node --test schreibreihe.test.mjs 2>&1 | grep -E "^# (pass|fail)"
echo "naiv (erwartet: rot)";      MUSTER_VARIANTE=naiv nice -n 10 node --test schreibreihe.test.mjs 2>&1 | grep -E "^# (pass|fail)"
for m in vorgaengerAusVorschau keinFrischerStand keinAnkerReplay keinGestenschutz keinAnhalten sendetOhneAnker \
         abgewieseneZuegeBleiben keinAbgleich keineUeberholtWache; do
  rot=$(MUSTER_VARIANTE="mutant:$m" nice -n 10 timeout 60 node --test schreibreihe.test.mjs 2>&1 | grep '^not ok' | sed -E 's/not ok [0-9]+ - (S[0-9]+|O[0-9]+).*/\1/' | tr '\n' ' ')
  echo "mutant $m -> rot: ${rot:-(keiner)}"
done
