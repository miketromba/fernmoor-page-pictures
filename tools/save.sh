#!/usr/bin/env bash
# Puts the set in new/ into the repository, on top of whatever is there by now.
set -euo pipefail
branch="${BRANCH:-main}"
[ -d new ] || { echo "Nothing new to save."; exit 0; }
set_dir="$(dirname "$(find new -name SHA256SUMS | head -1)")"
[ -f "$set_dir/record.json" ] || { echo "new/ holds no finished set."; exit 1; }

# An outside clock: DigiCert signs the fingerprints with the time. Free, no account. Without an answer we go on.
if [ ! -s "$set_dir/SHA256SUMS.tsr" ]; then
  openssl ts -query -data "$set_dir/SHA256SUMS" -sha256 -cert -out new/q.tsq 2>/dev/null || true
  for url in ${TIME_URL:-http://timestamp.digicert.com http://timestamp.digicert.com}; do
    if curl -fsS -m 20 -H 'Content-Type: application/timestamp-query' --data-binary @new/q.tsq "$url" -o new/r.tsr \
       && openssl ts -reply -in new/r.tsr -text 2>/dev/null | grep -q 'Status: Granted'; then
      cp new/r.tsr "$set_dir/SHA256SUMS.tsr"; echo "The time is signed."; break
    fi
    echo "No signed time from $url."
  done
fi

for try in 1 2 3 4 5 6; do
  if git fetch -q --depth=1 origin "$branch" && git reset -q --hard FETCH_HEAD; then
    mkdir -p kept
    cp -R new/20* kept/
    node tools/index.mjs
    git add -A kept README.md CHANGES.md latest.json
    git commit -q -m "Kept $(basename "$set_dir")"
    if git push -q origin "HEAD:$branch"; then echo "Saved $(basename "$set_dir")."; exit 0; fi
  fi
  echo "Try $try to save didn't work."; sleep $((try * ${SAVE_PAUSE:-5}))
done
echo "The set could not be saved in the repository."; exit 1
