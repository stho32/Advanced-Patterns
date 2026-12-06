#!/usr/bin/env bash
# Spielt Referenz, naive Lösung (alle Schutzmechanismen aus) und je einen Mutanten pro Schutzmechanismus gegen die Tests (Node 20, keine Abhängigkeiten).
# Die Tests öffnen einen kleinen HTTP-Dienst auf einem freien Port zwischen 20000 und 29999.
cd "$(dirname "$0")" || exit 1
echo "referenz (erwartet: grün)"; MUSTER_VARIANTE=referenz nice -n 10 timeout 120 node --test dienst.test.mjs 2>&1 | grep -E "^# (pass|fail)"
echo "naiv (erwartet: rot)";      MUSTER_VARIANTE=naiv nice -n 10 timeout 120 node --test dienst.test.mjs 2>&1 | grep -E "^# (pass|fail)"
for m in keinAbweisenVorLesen koerperVorForm deleteLiestKoerper rechtNurRolle zugangVorgabeSitzung sucheMitAnmeldename nullFelder existenzOrakel \
         konfliktVorKennung kennungVorRecht anlageSperreFremderVerlauf pruefungVorDerSperre protokollMitText routeOhneVorgabeOffen \
         filterUnbekanntLiefertAlle ausweisRueckfallCookie abweisungSchreibt versionLax; do
  rot=$(MUSTER_VARIANTE="mutant:$m" nice -n 10 timeout 120 node --test dienst.test.mjs 2>&1 | grep '^not ok' | sed -E 's/not ok [0-9]+ - ([A-Z][0-9]+).*/\1/' | tr '\n' ' ')
  echo "mutant $m -> rot: ${rot:-(keiner)}"
done
