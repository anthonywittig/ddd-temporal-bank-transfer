#!/usr/bin/env bash
# One command to get the whole demo running in Docker — Temporal (backed by
# Postgres), its UI, one worker per bounded context, and the seeded account
# entities. Nothing runs on the host; every stack setting lives literally in
# deploy/docker-compose.yml.
#
#   ./run.sh                 start everything and seed the accounts
#   ./run.sh transfer        transfer $25.00 from alice to bob
#   ./run.sh transfer acct-alice acct-bob 5000 USD alice
#   ./run.sh logs [service]  tail logs (worker-banking, worker-apps, temporal, ...)
#   ./run.sh ps              stack status
#   ./run.sh down            stop the stack (state survives in volumes)
#   ./run.sh destroy         stop the stack and delete its volumes

set -euo pipefail
cd "$(dirname "$0")"

compose() { docker compose -f deploy/docker-compose.yml "$@"; }

cmd="${1:-up}"
[ $# -gt 0 ] && shift

case "$cmd" in
  up)
    echo "==> Temporal server + UI"
    compose up -d --wait postgres temporal temporal-ui
    echo "==> Workers (one per bounded context) + API"
    compose up -d --build --wait worker-banking worker-apps api
    echo "==> Seeding account entities (alice: \$500 USD, bob: €250 EUR)"
    compose run --rm --build seed
    echo
    echo "Up. Try:"
    echo "  ./run.sh transfer                                     # \$25.00 alice -> bob"
    echo "  ./run.sh transfer acct-alice acct-bob 999999 USD alice  # rejected: insufficient funds"
    echo "  ./run.sh transfer acct-alice acct-bob 2500 USD bob      # rejected: not bob's account"
    echo
    echo "Web UI:      http://localhost:8081"
    echo "Temporal UI: http://localhost:8080"
    ;;
  transfer)
    compose run --rm transfer "$@"
    ;;
  seed)
    compose run --rm seed
    ;;
  logs)
    compose logs -f "$@"
    ;;
  ps)
    compose ps
    ;;
  down)
    compose down
    ;;
  destroy)
    compose down -v
    ;;
  *)
    echo "usage: ./run.sh [up|transfer|seed|logs|ps|down|destroy]" >&2
    exit 1
    ;;
esac
