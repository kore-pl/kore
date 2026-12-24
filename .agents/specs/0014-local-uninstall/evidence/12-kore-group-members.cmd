for g in $(getent group | grep "^kore" | cut -d: -f1); do mem=$(getent group "$g" | cut -d: -f4); echo "$g members=[$mem]"; done
