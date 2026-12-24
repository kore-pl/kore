f=/home/pt/.cache/go-build/.dsh-write-probe-0016; printf "ok\n" > "$f"; echo "write_exit=$?"; test -s "$f"; echo "test_exit=$?"; rm -f -- "$f"; echo "rm_exit=$?"; test ! -e "$f"; echo "gone_exit=$?"
