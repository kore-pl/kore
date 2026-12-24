ls -la .tmp; echo "--- top-level du ---"; du -sh .tmp/* 2>/dev/null | sort -h | tail -10
