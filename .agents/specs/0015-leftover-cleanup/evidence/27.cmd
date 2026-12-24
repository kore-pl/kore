git status --porcelain | grep -E '(^D| D)' || echo 'NO-DELETED-TRACKED-FILES'
