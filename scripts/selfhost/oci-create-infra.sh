#!/usr/bin/env bash
# Create the Dokan VCN + public subnet + firewall rules on OCI, then launch the Always Free
# Ampere A1 instance. Idempotent: reuses anything that already exists and prints the OCIDs.
#
#   ./oci-create-infra.sh            # network only, then try launching the instance
#   ./oci-create-infra.sh --net-only
set -uo pipefail
export SUPPRESS_LABEL_WARNING=True
OCI="${OCI:-$HOME/.local/bin/oci}"

TEN="ocid1.tenancy.oc1..aaaaaaaatvcsq2px63mp5mnqmofqbcoypppzdz3feb5bmvarmdelnaegj7cq"
AD="mNdd:AP-MUMBAI-1-AD-1"
IMAGE="ocid1.image.oc1.ap-mumbai-1.aaaaaaaa4sogqgbnshyvaejsymmzrq424rjlxzp2rdmmi3dftvd4tiqvoifq"
SHAPE="VM.Standard.A1.Flex"
OCPUS="${OCPUS:-2}"
MEMGB="${MEMGB:-12}"
STATE="$HOME/.oci/dokan-infra.json"
SSH_PUB="$HOME/.ssh/oracle_dokan_ed25519.pub"

j() { python3 -c "import json,sys;d=json.load(sys.stdin);print(d$1)" 2>/dev/null; }

# ---------------------------------------------------------------- VCN
VCN_ID=$($OCI network vcn list --compartment-id "$TEN" --display-name dokan-vcn \
  --query 'data[0].id' --raw-output 2>/dev/null)
if [ -z "$VCN_ID" ] || [ "$VCN_ID" = "null" ]; then
  echo "creating vcn..."
  VCN_ID=$($OCI network vcn create --compartment-id "$TEN" --cidr-blocks '["10.0.0.0/16"]' \
    --display-name dokan-vcn --dns-label dokanvcn --wait-for-state AVAILABLE \
    --query 'data.id' --raw-output)
fi
echo "VCN=$VCN_ID"

DEFAULT_RT=$($OCI network vcn get --vcn-id "$VCN_ID" --query 'data."default-route-table-id"' --raw-output)
DEFAULT_SL=$($OCI network vcn get --vcn-id "$VCN_ID" --query 'data."default-security-list-id"' --raw-output)

# ---------------------------------------------------------------- internet gateway + default route
IG_ID=$($OCI network internet-gateway list --compartment-id "$TEN" --vcn-id "$VCN_ID" \
  --query 'data[0].id' --raw-output 2>/dev/null)
if [ -z "$IG_ID" ] || [ "$IG_ID" = "null" ]; then
  echo "creating internet gateway..."
  IG_ID=$($OCI network internet-gateway create --compartment-id "$TEN" --vcn-id "$VCN_ID" \
    --is-enabled true --display-name dokan-ig --wait-for-state AVAILABLE --query 'data.id' --raw-output)
fi
echo "IG=$IG_ID"
$OCI network route-table update --rt-id "$DEFAULT_RT" --force \
  --route-rules "[{\"destination\":\"0.0.0.0/0\",\"networkEntityId\":\"$IG_ID\"}]" >/dev/null && echo "default route -> internet gateway"

# ---------------------------------------------------------------- firewall: 80 + 443 (22 is already open)
$OCI network security-list update --security-list-id "$DEFAULT_SL" --force \
  --ingress-security-rules "[
    {\"protocol\":\"6\",\"source\":\"0.0.0.0/0\",\"isStateless\":false,\"tcpOptions\":{\"destinationPortRange\":{\"min\":22,\"max\":22}}},
    {\"protocol\":\"6\",\"source\":\"0.0.0.0/0\",\"isStateless\":false,\"tcpOptions\":{\"destinationPortRange\":{\"min\":80,\"max\":80}}},
    {\"protocol\":\"6\",\"source\":\"0.0.0.0/0\",\"isStateless\":false,\"tcpOptions\":{\"destinationPortRange\":{\"min\":443,\"max\":443}}},
    {\"protocol\":\"6\",\"source\":\"10.0.0.0/16\",\"isStateless\":false}
  ]" >/dev/null && echo "security list: 22, 80, 443 open + intra-vcn"

# ---------------------------------------------------------------- public subnet
SUBNET_ID=$($OCI network subnet list --compartment-id "$TEN" --vcn-id "$VCN_ID" \
  --query 'data[0].id' --raw-output 2>/dev/null)
if [ -z "$SUBNET_ID" ] || [ "$SUBNET_ID" = "null" ]; then
  echo "creating subnet..."
  SUBNET_ID=$($OCI network subnet create --compartment-id "$TEN" --vcn-id "$VCN_ID" \
    --cidr-block 10.0.0.0/24 --display-name dokan-public --dns-label dokanpub \
    --route-table-id "$DEFAULT_RT" --security-list-ids "[\"$DEFAULT_SL\"]" \
    --wait-for-state AVAILABLE --query 'data.id' --raw-output)
fi
echo "SUBNET=$SUBNET_ID"

python3 - "$VCN_ID" "$SUBNET_ID" "$STATE" <<'PY'
import json, sys
vcn, subnet, path = sys.argv[1], sys.argv[2], sys.argv[3]
json.dump({"vcn": vcn, "subnet": subnet}, open(path, "w"), indent=1)
print("saved", path)
PY

[ "${1:-}" = "--net-only" ] && exit 0

# ---------------------------------------------------------------- instance (retry on capacity)
if $OCI compute instance list --compartment-id "$TEN" --display-name dokan-app \
     --query 'data[0].id' --raw-output 2>/dev/null | grep -q ocid1.instance; then
  echo "instance dokan-app already exists"
else
  for attempt in 1 2 3 4 5 6 7 8 9 10; do
    echo "== launch attempt $attempt ($(date -u +%H:%M:%SZ))"
    OUT=$($OCI compute instance launch --compartment-id "$TEN" --availability-domain "$AD" \
      --shape "$SHAPE" --shape-config "{\"ocpus\":$OCPUS,\"memoryInGBs\":$MEMGB}" \
      --subnet-id "$SUBNET_ID" \
      --display-name dokan-app --assign-public-ip true \
      --metadata "{\"ssh_authorized_keys\":\"$(cat "$SSH_PUB")\"}" \
      --source-details '{"sourceType":"image","imageId":"'"$IMAGE"'","bootVolumeSizeInGBs":100}' \
      --wait-for-state RUNNING 2>&1)
    if echo "$OUT" | grep -qi 'Out of host capacity\|capacity'; then
      echo "   capacity unavailable, retrying in 60s"
      sleep 60
      continue
    fi
    echo "$OUT" | tail -5
    break
  done
fi

echo "== public ip"
$OCI compute instance list --compartment-id "$TEN" --display-name dokan-app \
  --query 'data[0].id' --raw-output 2>/dev/null | while read -r IID; do
  [ -n "$IID" ] && $OCI compute instance list-vnics --instance-id "$IID" \
    --query 'data[0]."public-ip"' --raw-output
done
echo "== done $(date -u +%FT%TZ)"
