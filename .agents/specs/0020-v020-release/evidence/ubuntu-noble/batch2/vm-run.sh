set -u
export PATH=/usr/local/go/bin:$PATH
ROOT=/home/kore/_work
mkdir -p "$ROOT"
for id in db-postgres discover dns echo file; do
  echo "=== $id ==="
  rm -rf "$ROOT/$id"
  mkdir -p "$ROOT/$id"
  tar -xzf /home/kore/_scratch/kore-plugin-$id.tgz -C "$ROOT"
  cd "$ROOT/kore-plugin-$id"
  ver=$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' info.json | head -n1)
  echo "VERSION=$ver"
  echo "--- make dist #1 ---"
  make dist 2>&1 | tail -6; echo "DIST1_EXIT=${PIPESTATUS[0]}"
  sha1=$(sha256sum "dist/$id-$ver.tar.gz" | cut -d' ' -f1)
  sz1=$(stat -c%s "dist/$id-$ver.tar.gz")
  echo "DIST1_SHA=$sha1 SIZE=$sz1"
  echo "--- make dist #2 ---"
  make dist 2>&1 | tail -6; echo "DIST2_EXIT=${PIPESTATUS[0]}"
  sha2=$(sha256sum "dist/$id-$ver.tar.gz" | cut -d' ' -f1)
  sz2=$(stat -c%s "dist/$id-$ver.tar.gz")
  echo "DIST2_SHA=$sha2 SIZE=$sz2"
  if [ "$sha1" = "$sha2" ]; then echo "SHA_MATCH=YES"; else echo "SHA_MATCH=NO"; fi
  echo "TAR_FIRST=$(tar -tzf "dist/$id-$ver.tar.gz" | head -1)"
  echo "INFO_SIZE=$(sed -n 's/.*"size_bytes"[[:space:]]*:[[:space:]]*\([0-9]*\).*/\1/p' info.json | head -n1)"
  echo "--- gofmt ---"
  out=$(gofmt -l .); echo "GOFMT_EXIT=0 OUTPUT=[$out]"
  echo "--- go vet ---"
  GOWORK=off go vet ./...; echo "VET_EXIT=$?"
  echo "--- go test ---"
  GOWORK=off go test ./... -count=1; echo "TEST_EXIT=$?"
  echo "--- git diff info.json ---"
  cp -f info.json /home/kore/_scratch/$id-info.json
  cp -f "dist/$id-$ver.tar.gz" /home/kore/_scratch/$id-$ver.tar.gz
  cp -f "dist/$id-$ver.tar.gz.sha256" /home/kore/_scratch/$id-$ver.tar.gz.sha256
done
echo "VM_RUN_DONE"
