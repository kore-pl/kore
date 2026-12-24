cd /home/pt/Work/GolandProjects/kore-pl/kore && for p in data config bin run logs .kore-local.yaml; do if [ -e "$p" ]; then echo "STILL_EXISTS $p"; else echo "GONE $p"; fi; done
