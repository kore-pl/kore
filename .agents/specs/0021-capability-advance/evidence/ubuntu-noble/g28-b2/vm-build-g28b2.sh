set -eux
export PATH=/usr/local/go/bin:$PATH
export GOTOOLCHAIN=local
cd /home/kore
mkdir -p kore-pl
tar xzf snapshot.tar.gz -C kore-pl
echo EXTRACT_OK

# 关键防误伤核对：kore/internal/core/config 必须存在
ls -l /home/kore/kore-pl/kore/internal/core/config/config.go
# 发行包目录必须存在
ls -l /home/kore/kore-pl/kore/dist/kore-0.2.0.tar.gz
# 29 个插件仓 + 索引仓
echo "REPO_COUNT=$(find /home/kore/kore-pl -maxdepth 1 -type d -name 'kore-plugin-*' | wc -l)"
ls /home/kore/kore-pl/kore-plugins/index/

cd /home/kore/kore-pl/kore
make build
./bin/kored version
sha256sum bin/kored

cd /home/kore/kore-pl
for spec in \
  'runtime-python:0.5.2' 'ssh-guard:0.7.1' 'waf:0.9.1' \
  'backup:0.7.2' 'cron:0.9.2' 'db-mysql:0.10.1' 'db-postgres:0.11.1'; do
  id=${spec%%:*}; ver=${spec##*:}
  pkg="kore-plugin-$id/dist/$id-$ver.tar.gz"
  test -f "$pkg"
  echo "$id $ver $(sha256sum "$pkg" | awk '{print $1}')"
done
echo VM_BUILD_OK
