#!/bin/sh
# Asks GitHub whether today's pictures are there, and sends a message to your phone when they aren't.
# Also keeps a second copy of the whole repository, in ./copy.
#   watch.sh day | late | week | copy | test
RAW="${RAW_BASE:-https://raw.githubusercontent.com}/$REPO/HEAD/latest.json"
NTFY="${NTFY_BASE:-https://ntfy.sh}/$NTFY_TOPIC"
today=$(date -u +%Y-%m-%d)

say() { # title, words
  echo "$(date -u '+%F %T') $1: $2"
  for i in 1 2 3 4 5; do
    wget -q -T 20 -O /dev/null --header "Title: $1" --header "Click: https://github.com/$REPO" --post-data "$2" "$NTFY" && return 0
    sleep $((i * ${PAUSE:-20}))
  done
  echo "The message could not be sent."; return 1
}

copy() { # no force: if somebody rewrites what was kept, this refuses and says so, and the old copy stays
  command -v git >/dev/null || apk add -q --no-cache git || return 1
  [ -d /copy/pictures.git ] || git init -q --bare -b main /copy/pictures.git || return 1
  git -C /copy/pictures.git fetch -q --no-tags "${GIT_BASE:-https://github.com}/$REPO" HEAD:refs/heads/main
}
if [ "$1" = copy ]; then
  for i in 1 2 3 4; do
    copy && { echo "$(date -u '+%F %T') The copy is up to date."; exit 0; }
    sleep $((i * ${PAUSE:-20}))
  done
  say "Page pictures: no second copy" "The server could not add today's sets to its own copy. If this comes two days running, see HOW.md, part 4."
  exit
fi

got=''
for i in 1 2 3 4; do
  got=$(wget -q -T 20 -O - "$RAW") && [ -n "$got" ] && break
  got=''; sleep $((i * ${PAUSE:-20}))
done
last=$(echo "$got" | sed -n 's/.*"lastCompleteDay":"\([0-9-]*\)".*/\1/p')

case "$1" in
  day|late)
    if [ "$last" = "$today" ]; then echo "$(date -u '+%F %T') $today is kept."
    elif [ -z "$got" ]; then say "Page pictures: can't look" "GitHub didn't let the server read $REPO, so it is not known whether today's pictures are kept. See HOW.md, part 4."
    else say "Page pictures: $today is missing" "Not all pages are kept for today. The last whole day is ${last:-none}. Press the button before midnight UTC: HOW.md, part 4."
    fi ;;
  week)
    n=0
    for back in 1 2 3 4 5 6 7; do
      d=$(date -u -d "@$(($(date +%s) - back * 86400))" +%Y-%m-%d)
      case "$got" in *"\"completeDays\":"*"\"$d\""*) n=$((n + 1)) ;; esac
    done
    say "Page pictures: $n of the last 7 days kept" "This comes every Monday. If one Monday it doesn't, the server's watch has stopped." ;;
  test) say "Page pictures: a test" "The watch can reach this phone. The last whole day it sees is ${last:-none yet}." ;;
  *) echo "watch.sh day|late|week|copy|test"; exit 2 ;;
esac
