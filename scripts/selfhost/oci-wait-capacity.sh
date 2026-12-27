#!/usr/bin/env bash
# Keep asking OCI for the Always Free Ampere A1 instance until capacity appears.
#
# "Out of host capacity" is normal for A1 in busy regions and is transient — Oracle frees cores
# as other tenants release them. This loops quietly, tries the full 2 OCPU/12 GB first and then
# a smaller 1 OCPU/6 GB footprint (still inside the Always Free allowance), and stops the moment
# an instance reaches RUNNING.
#
#   ./oci-wait-capacity.sh [max_attempts] [sleep_seconds]      # defaults: 120 attempts, 90s
set -uo pipefail
export SUPPRESS_LABEL_WARNING=True
OCI="$HOME/.local/bin/oci"

TEN="ocid1.tenancy.oc1..aaaaaaaatvcsq2px63mp5mnqmofqbcoypppzdz3feb5bmvarmdelnaegj7cq"
AD="mNdd:AP-MUMBAI-1-AD-1"
IMAGE="ocid1.image.oc1.ap-mumbai-1.aaaaaaaa4sogqgbnshyvaejsymmzrq424rjlxzp2rdmmi3dftvd4tiqvoifq"
SUBNET="$(python3 -c "import json;print(json.load(open('$HOME/.oci/dokan-infra.json'))['subnet'])")"
SSH_PUB="$(cat "$HOME/.ssh/oracle_dokan_ed25519.pub")"
MAX="${1:-120}"
SLEEP="${2:-90}"
LOG="$HOME/.oci/capacity-wait.log"

log() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*" | tee -a "$LOG"; }

existing=$($OCI compute instance list --compartment-id "$TEN" --display-name dokan-app \
  --query 'data[0].id' --raw-output 2>/dev/null)
if [ -n "$existing" ] && [ "$existing" != "null" ]; then
  log "instance already exists: $existing"
else
  for i in $(seq 1 "$MAX"); do
    if [ $((i % 2)) -eq 1 ]; then OCPUS=2; MEM=12; else OCPUS=1; MEM=6; fi
    log "attempt $i/$MAX — ${OCPUS} OCPU / ${MEM} GB"
    OUT=$($OCI compute instance launch \
      --compartment-id "$TEN" --availability-domain "$AD" \
      --shape VM.Standard.A1.Flex --shape-config "{\"ocpus\":$OCPUS,\"memoryInGBs\":$MEM}" \
      --subnet-id "$SUBNET" --display-name dokan-app --assign-public-ip true \
      --metadata "{\"ssh_authorized_keys\":\"$SSH_PUB\"}" \
      --source-details "{\"sourceType\":\"image\",\"imageId\":\"$IMAGE\",\"bootVolumeSizeInGBs\":100}" \
      --wait-for-state RUNNING 2>&1)
    if echo "$OUT" | grep -qi 'Out of host capacity\|InternalError'; then
      log "   no capacity yet"
    elif echo "$OUT" | grep -q '"lifecycle-state": "RUNNING"'; then
      IID=$(echo "$OUT" | python3 -c "import json,sys;print(json.load(sys.stdin)['data']['id'])")
      IP=$($OCI compute instance list-vnics --instance-id "$IID" --query 'data[0]."public-ip"' --raw-output)
      log "LAUNCHED ${OCPUS} OCPU/${MEM} GB — instance=$IID ip=$IP"
      echo "$IID" > "$HOME/.oci/dokan-instance-id"
      echo "$IP"  > "$HOME/.oci/dokan-public-ip"
      exit 0
    else
      log "   unexpected: $(echo "$OUT" | tr '\n' ' ' | cut -c1-200)"
    fi
    sleep "$SLEEP"
  done
  log "gave up after $MAX attempts"
  exit 1
fi
