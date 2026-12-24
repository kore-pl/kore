cd /home/pt/Work/GolandProjects/kore-pl/kore && git status --short | grep -E "(^| )(\.\/)?(data|config|bin|run|logs)\/|\.kore-local\.yaml" || echo "(no runtime paths in git status)"
