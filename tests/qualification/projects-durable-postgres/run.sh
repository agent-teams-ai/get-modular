#!/bin/sh
set -eu

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd -P)
scratch=$(CDPATH='' cd -- "${PROJECTS_DURABLE_SCRATCH_ROOT:?Set a private Linux TEST scratch root}" && pwd -P)
postgres=$(CDPATH='' cd -- "${PROJECTS_DURABLE_POSTGRES_BIN:?Set the PostgreSQL 19.0 bin directory}" && pwd -P)
fixture=${PROJECTS_DURABLE_FIXTURE:-"$here/../consumer-fixtures/projects-history"}
evidence=${PROJECTS_DURABLE_EVIDENCE:?Set a new absolute evidence directory}
case "$evidence" in /*) ;; *) printf '%s\n' 'Evidence directory must be absolute' >&2; exit 2 ;; esac

test "$(node --version)" = v26.12.1
test "$(uname -s -m)" = 'Linux x86_64'
preparation=composition/create-projects-live-preparation.ts
variant="$fixture/variants/live/src/$preparation.fixture"
if [ ! -f "$fixture/src/$preparation" ]; then
  test -f "$variant"
fi
for program in initdb postgres pg_ctl psql; do
  test -x "$postgres/$program"
done

umask 077
mkdir -- "$evidence"
stage=$(mktemp -d "$scratch/l33.XXXXXX")
native_started=0
finish() {
  if [ "$native_started" -eq 0 ] || grep -q '"cleanupErrors": \[\]' "$stage/cleanup.json"; then
    rm -rf -- "$stage"
    printf '%s\n' "Removed isolated stage $stage" > "$evidence/scoped-removal.txt"
  else
    printf '%s\n' "Native cleanup is unconfirmed. Retained isolated stage $stage" >&2
  fi
}
trap finish EXIT
test "$(printf '%s' "$stage/run/cluster/socket/.s.PGSQL.5432" | wc -c)" -lt 104
mkdir -p "$stage/archives" "$stage/projects" "$stage/tmp"
cp "$here"/archive-identities.json "$here"/tsconfig.json "$stage/"
mkdir "$stage/fixtures"
for file in package.json package-lock.json driver.ts projects-store.ts projects-owner.ts \
  fixtures/cluster.ts fixtures/native-owner.ts fixtures/postgres-host-proxy.ts; do
  cp "$here/$file.fixture" "$stage/$file"
done
cp -R "$fixture/src" "$stage/projects/"
if [ ! -f "$stage/projects/src/$preparation" ]; then
  cp "$variant" "$stage/projects/src/$preparation"
fi
cd -- "$stage"
export TMPDIR="$stage/tmp" NPM_CONFIG_CACHE="$stage/npm-cache"
export PROJECTS_DURABLE_TEST_STAGE="$stage" PROJECTS_DURABLE_POSTGRES_BIN="$postgres"
{
  for package in @get-modular/core@0.9.0 @get-modular/assembly@0.9.0 @get-modular/resources@0.3.0 @get-modular/conformance@0.7.0 live-module-updates@0.6.0; do
    npm pack "$package" --ignore-scripts --registry=https://registry.npmjs.org --pack-destination archives
  done
} > "$evidence/archive-fetch.log" 2>&1
npm ci --ignore-scripts --strict-peer-deps --engine-strict --registry=https://registry.npmjs.org > "$evidence/frozen-install.log" 2>&1
node_modules/.bin/tsc -p tsconfig.json > "$evidence/types.log" 2>&1
native_started=1
status=0
node driver.ts > "$evidence/native-run.log" 2>&1 || status=$?
printf '%s\n' "$status" > "$evidence/native-run.exit"
for file in fixture-sources.json results.json cleanup.json run/cluster/server.log; do
  if test -f "$file"; then cp "$file" "$evidence/"; fi
done
exit "$status"
