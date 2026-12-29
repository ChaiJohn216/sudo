#!/usr/bin/env bash
set -euo pipefail

# One-click Google Cloud Run deployment for iReport
# Required env vars:
#   GCP_PROJECT_ID        - Google Cloud project ID
#   GITHUB_LEDGER_OWNER   - GitHub owner/org of the public ireport-ledger repo
#   GITHUB_CLIENT_ID      - GitHub OAuth App Client ID
#
# Secrets (choose ONE of the following):
#   Option A (Recommended - Google Secret Manager):
#     USE_SECRET_MANAGER=true
#     expects secrets named: ireport-ledger-token, ireport-oauth-secret, ireport-session-secret
#   Option B (Direct env vars):
#     GITHUB_LEDGER_TOKEN, GITHUB_CLIENT_SECRET, SESSION_SECRET

: "${GCP_PROJECT_ID:?Set GCP_PROJECT_ID}"
: "${GITHUB_LEDGER_OWNER:?Set GITHUB_LEDGER_OWNER}"
: "${GITHUB_CLIENT_ID:?Set GITHUB_CLIENT_ID}"

GCP_REGION="${GCP_REGION:-asia-east1}"
CLOUD_RUN_SERVICE="${CLOUD_RUN_SERVICE:-ireport}"
GITHUB_LEDGER_REPO="${GITHUB_LEDGER_REPO:-ireport-ledger}"
GITHUB_LEDGER_BRANCH="${GITHUB_LEDGER_BRANCH:-main}"
USE_SECRET_MANAGER="${USE_SECRET_MANAGER:-false}"

# Single --set-env-vars string using custom delimiter ^@^ so values containing commas never break
ENV_VARS="^@^NODE_ENV=production@LEDGER_MODE=github@ENABLE_DEV_AUTH=false@GITHUB_LEDGER_OWNER=${GITHUB_LEDGER_OWNER}@GITHUB_LEDGER_REPO=${GITHUB_LEDGER_REPO}@GITHUB_LEDGER_BRANCH=${GITHUB_LEDGER_BRANCH}@GITHUB_CLIENT_ID=${GITHUB_CLIENT_ID}@LEDGER_SYNC_INTERVAL_MS=30000"
if [[ -n "${PUBLIC_ORIGIN:-}" ]]; then
  ENV_VARS="${ENV_VARS}@PUBLIC_ORIGIN=${PUBLIC_ORIGIN}"
fi

DEPLOY_ARGS=(
  run deploy "${CLOUD_RUN_SERVICE}"
  --project "${GCP_PROJECT_ID}"
  --region "${GCP_REGION}"
  --source .
  --allow-unauthenticated
  --min-instances 0
  --max-instances 2
  --cpu 1
  --memory 512Mi
  --port 8080
)

if [[ "${USE_SECRET_MANAGER}" == "true" ]]; then
  DEPLOY_ARGS+=(
    --set-env-vars "${ENV_VARS}"
    --set-secrets "GITHUB_LEDGER_TOKEN=ireport-ledger-token:latest,GITHUB_CLIENT_SECRET=ireport-oauth-secret:latest,SESSION_SECRET=ireport-session-secret:latest"
  )
else
  : "${GITHUB_LEDGER_TOKEN:?Set GITHUB_LEDGER_TOKEN (or USE_SECRET_MANAGER=true)}"
  : "${GITHUB_CLIENT_SECRET:?Set GITHUB_CLIENT_SECRET (or USE_SECRET_MANAGER=true)}"
  : "${SESSION_SECRET:?Set SESSION_SECRET (or USE_SECRET_MANAGER=true)}"
  ENV_VARS="${ENV_VARS}@GITHUB_LEDGER_TOKEN=${GITHUB_LEDGER_TOKEN}@GITHUB_CLIENT_SECRET=${GITHUB_CLIENT_SECRET}@SESSION_SECRET=${SESSION_SECRET}"
  DEPLOY_ARGS+=(--set-env-vars "${ENV_VARS}")
fi

echo "Deploying ${CLOUD_RUN_SERVICE} to Google Cloud Run (${GCP_PROJECT_ID} / ${GCP_REGION})..."
gcloud "${DEPLOY_ARGS[@]}"

SERVICE_URL=$(gcloud run services describe "${CLOUD_RUN_SERVICE}" --project "${GCP_PROJECT_ID}" --region "${GCP_REGION}" --format 'value(status.url)')
echo ""
echo "Deployed successfully: ${SERVICE_URL}"
echo "Update PUBLIC_ORIGIN if not yet set and configure your GitHub OAuth App Callback URL to:"
echo "  ${SERVICE_URL}/api/auth/callback"
