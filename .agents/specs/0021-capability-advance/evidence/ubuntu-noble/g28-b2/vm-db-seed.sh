set -eux
export DEBIAN_FRONTEND=noninteractive
sudo systemctl enable --now mariadb
sudo systemctl enable --now postgresql

sudo mysql <<'SQL'
CREATE DATABASE IF NOT EXISTS demo_app CHARACTER SET utf8mb4;
CREATE USER IF NOT EXISTS 'koredemo'@'127.0.0.1' IDENTIFIED BY '';
GRANT ALL PRIVILEGES ON demo_app.* TO 'koredemo'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL
mysql -h 127.0.0.1 -u koredemo demo_app <<'SQL'
DROP TABLE IF EXISTS orders;
CREATE TABLE orders (id INT PRIMARY KEY, customer VARCHAR(64), amount DECIMAL(10,2), status VARCHAR(16));
INSERT INTO orders VALUES (1,'Acme',299.00,'paid'),(2,'Globex',128.50,'paid'),(3,'Initech',79.90,'pending');
SELECT COUNT(*) AS orders_count FROM orders;
SQL

PGVER=$(ls /etc/postgresql | head -1)
echo "PG_CLUSTER=$PGVER"
if ! grep -q '^host all all 127.0.0.1/32 trust' "/etc/postgresql/$PGVER/main/pg_hba.conf"; then
  echo 'host all all 127.0.0.1/32 trust' | sudo tee -a "/etc/postgresql/$PGVER/main/pg_hba.conf"
fi
sudo systemctl reload postgresql
sudo -u postgres psql -tc "SELECT 1 FROM pg_roles WHERE rolname='koredemo'" | grep -q 1 || sudo -u postgres psql -c "CREATE ROLE koredemo LOGIN;"
sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='demo_app'" | grep -q 1 || sudo -u postgres psql -c "CREATE DATABASE demo_app OWNER koredemo;"
psql -h 127.0.0.1 -U koredemo -d demo_app <<'SQL'
DROP TABLE IF EXISTS orders;
CREATE TABLE orders (id INT PRIMARY KEY, customer VARCHAR(64), amount NUMERIC(10,2), status VARCHAR(16));
INSERT INTO orders VALUES (1,'Acme',299.00,'paid'),(2,'Globex',128.50,'paid'),(3,'Initech',79.90,'pending');
SELECT COUNT(*) AS orders_count FROM orders;
SQL
echo VM_DB_SEED_OK
