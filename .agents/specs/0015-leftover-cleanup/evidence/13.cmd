git ls-files --others --exclude-standard dist/ | tr '\n' '\0' | xargs -0 du -ch | tail -1
