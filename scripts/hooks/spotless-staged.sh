#!/bin/sh
# Formata com o Spotless só os arquivos recebidos (os que estão em stage),
# sem tocar em arquivos não rastreados ou fora do commit.
# O Spotless aceita -DspotlessFiles com expressões regulares comparadas ao
# caminho absoluto; o separador vira [\\/] para funcionar no Windows e no Linux.
set -e
[ "$#" -eq 0 ] && exit 0
patterns=""
for file in "$@"; do
  escaped=$(printf '%s' "$file" | sed -e 's/\./\\./g' -e 's#/#[\\\\/]#g')
  patterns="${patterns:+$patterns,}.*${escaped}"
done
exec mvn -q -f backend/pom.xml spotless:apply "-DspotlessFiles=$patterns"
