set -eux
export PATH=/usr/local/go/bin:$PATH
export GOTOOLCHAIN=local
cd /home/kore/kore-plugin-panel-web
go mod edit -replace github.com/pengtang1024/kore/pkg/pluginapi=../kore/pkg/pluginapi
git diff go.mod || true
pnpm -C web install --frozen-lockfile
pnpm -C web run build
make build
make dist
cd /home/kore/kore
make build
ls -la /home/kore/kore/bin/kored /home/kore/kore-plugin-panel-web/bin/panel-web /home/kore/kore-plugin-panel-web/dist/*.tar.gz
echo VM_BUILD_OK
