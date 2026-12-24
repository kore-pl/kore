pgrep -x kored || echo "(no kored process)"; ps -eo comm= | grep -x kored || echo "(no kored in ps comm)"
