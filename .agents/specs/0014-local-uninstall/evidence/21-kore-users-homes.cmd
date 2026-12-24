getent passwd | grep "^kore-" | cut -d: -f1,6; ls -ld /home/kore-* /var/spool/mail/kore-* 2>&1
