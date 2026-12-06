#!/usr/bin/env bash
# Referenz, naive Lösung (alle Schalter aus: MUT=alle) und je ein Mutant je Schutzmechanismus gegen die Tests (Node 20, keine Abhängigkeiten).
# Echte Ports nur 20000–29999, Last niedrig (nice 10); keine Wartezeiten, keine Datenbank, kein Dienst auf 46767/46780.
cd "$(dirname "$0")" || exit 1
lauf() { MUT="$1" nice -n 10 timeout 120 node --test ehrlich.test.mjs 2>&1; }
zeige() { grep -E '^# (pass|fail)' | tr '\n' ' '; echo; }
for i in 1 2 3; do echo -n "referenz Lauf $i (erwartet: grün): "; lauf "" | zeige; done
echo -n "naiv MUT=alle (erwartet: rot): "; lauf alle | zeige
echo "naiv rot: $(lauf alle | grep '^not ok' | sed -E 's/not ok [0-9]+ - (E[0-9][a-z]).*/\1/' | tr '\n' ' ')"
for m in nichtIdempotent alleFehlerSchlucken endkontrolleLeer \
         verbotenErlaubt bind0 bereichUeberlappungIgnorieren keineSperre freigabeVorNeustart totSperreBlockiert \
         zaehlerAmCache ohnePositivkontrolle \
         liestQuelltext \
         rohtext nurEinPfad nurGanzerWert \
         absoluteZahl rueckfuellungFehlt \
         ausgangVorgabe direktKuerzbar \
         festePause ohneVormerken; do
  rot=$(lauf "$m" | grep '^not ok' | sed -E 's/not ok [0-9]+ - (E[0-9][a-z]).*/\1/' | tr '\n' ' ')
  echo "mutant $m -> rot: ${rot:-(KEINER — Mutant überlebt)}"
done
