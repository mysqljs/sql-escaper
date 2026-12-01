#!/usr/bin/env bash

DIR="$(cd "$(dirname "$0")" && pwd)"

labels() {
  node -e "import('$DIR/cases.js').then(m => m.$1.forEach((c, i) => console.log(i + ':' + c.label)))"
}

heading() {
  echo ""
  echo "[$1/$TOTAL] $2"
  echo ""
}

FORMAT_LABELS=$(labels cases)
TO_POSITIONAL_LABELS=$(labels toPositionalCases)
FORMAT_TOTAL=$(echo "$FORMAT_LABELS" | wc -l)
TOTAL=$((FORMAT_TOTAL + $(echo "$TO_POSITIONAL_LABELS" | wc -l)))

echo "$FORMAT_LABELS" | while IFS=: read -r i label; do
  heading $((i + 1)) "$label"

  hyperfine --warmup 3 -N \
    --command-name sqlstring "env CASE=$i node $DIR/sqlstring.js" \
    --command-name sql-escaper "env CASE=$i node $DIR/sql-escaper.js"
done

echo "$TO_POSITIONAL_LABELS" | while IFS=: read -r i label; do
  heading $((FORMAT_TOTAL + i + 1)) "$label"

  hyperfine --warmup 3 -N \
    --command-name sql-escaper "env CASE=$i node $DIR/to-positional.js"
done
