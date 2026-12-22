#!/usr/bin/env bash
set -euo pipefail

profile=${1:-}
report_dir=${2:-}
case "$profile" in
  base|ai) ;;
  *) echo "Usage: bash scripts/test-compose-ci.sh {base|ai} [report-directory]" >&2; exit 2 ;;
esac

cd "$(dirname "$0")/.."
export NETPULSE_APP_IMAGE=netpulse-app:local
export NETPULSE_AI_IMAGE=netpulse-ai-service:local
export NETPULSE_RAG_IMAGE=netpulse-ai-service:rag
export MSYS_NO_PATHCONV=1
compose=(docker compose -p "netpulse-ci-$profile-$$" -f docker-compose.yml -f .github/compose.ci.yaml)
if [[ "$profile" == ai ]]; then
  compose+=(-f compose.rag.yml)
fi

cleanup() {
  local status=$?
  if (( status != 0 )); then
    "${compose[@]}" ps --all || true
    "${compose[@]}" logs --no-color || true
  fi
  "${compose[@]}" down --volumes || true
}
trap cleanup EXIT

"${compose[@]}" up --build --detach --wait --wait-timeout 300
"${compose[@]}" exec -T app node scripts/smoke.mjs --require-services --diagnose --monitoring

if [[ "$profile" == base ]]; then
  "${compose[@]}" exec -T ai-service python - < ai-service/tests/test_http_contract.py
  "${compose[@]}" exec -T app node < backend/tests/llmClient.test.cjs
  "${compose[@]}" exec -T app node --input-type=module < scripts/test-ownership.mjs
  "${compose[@]}" exec -T app node --input-type=module < scripts/test-pdf-answers.mjs
else
  "${compose[@]}" exec -T app node --input-type=module - --require-ai < scripts/test-pdf-answers.mjs
  "${compose[@]}" exec -T ai-service sh -c 'cat > /tmp/netpulse-retrieval-ci.json' < evaluation/retrieval_cases.json
  evaluation_command=("${compose[@]}" exec -T -e RAG_EVAL_FIXTURE=/tmp/netpulse-retrieval-ci.json ai-service python -)
  if [[ -n "$report_dir" ]]; then
    mkdir -p "$report_dir"
    "${evaluation_command[@]}" < evaluation/evaluate_retrieval.py | tee "$report_dir/retrieval.json"
    "${compose[@]}" exec -T ai-service cat /app/ml-artifacts/evaluation.json > "$report_dir/telemetry-models.json"
    "${compose[@]}" exec -T ai-service cat /app/phase5-artifacts/forecast.json > "$report_dir/traffic-forecast.json"
  else
    "${evaluation_command[@]}" < evaluation/evaluate_retrieval.py
  fi
fi
