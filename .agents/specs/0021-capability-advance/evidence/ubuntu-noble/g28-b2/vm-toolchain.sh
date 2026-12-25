set -eux
export DEBIAN_FRONTEND=noninteractive
export PATH=/usr/local/go/bin:$PATH
export GOTOOLCHAIN=local

sudo apt-get update -y
sudo apt-get install -y make gcc git curl ca-certificates xz-utils tar python3 jq file imagemagick

curl -fsSLO https://nodejs.org/dist/v24.21.0/node-v24.21.0-linux-x64.tar.xz
sudo tar -xJf node-v24.21.0-linux-x64.tar.xz -C /usr/local --strip-components=1
sudo npm install -g --allow-scripts=pnpm pnpm@12.26.0

curl -fsSLO https://go.dev/dl/go1.26.8.linux-amd64.tar.gz
sudo tar -C /usr/local -xzf go1.26.8.linux-amd64.tar.gz

mkdir -p /home/kore/pw && cd /home/kore/pw
npm init -y
npm install playwright@1.66.1
npx playwright install --with-deps chromium

# 数据库（尽力安装；失败不阻断主流程）
set +e
sudo apt-get install -y mariadb-server postgresql > /home/kore/db-install.log 2>&1
echo DB_INSTALL_EXIT=$?
sudo systemctl enable --now mariadb 2>/dev/null; echo MARIADB_START_EXIT=$?
sudo systemctl enable --now postgresql 2>/dev/null; echo PG_START_EXIT=$?
set -e

echo "=== VERSIONS ==="
node --version
pnpm --version
go version
make --version | head -1
gcc --version | head -1
git --version
npx playwright --version
ls /home/kore/.cache/ms-playwright/
echo VM_TOOLCHAIN_OK
