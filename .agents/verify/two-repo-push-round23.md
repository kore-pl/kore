# Two-repo push — round23

Workspace: `/home/pt/Work/GolandProjects/kore-pl`

## Command 1 — push kore

```
GIT_TERMINAL_PROMPT=0 timeout 60s git -C kore -c http.sslVerify=false -c http.curloptResolve=gitea.iouf.cn:443:106.119.160.250 push origin main
```

- push exit code: `0`
- stderr (non-fatal credential-store lock warning): `fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统`
- push result: `To https://gitea.iouf.cn/kore-pl/kore.git` / `75c175a..be5cd2a  main -> main`

rev-list: `git -C kore rev-list --left-right --count origin/main...HEAD`

```
0	0
```

- rev-list exit code: `0`

## Command 2 — push kore-plugins (index)

```
GIT_TERMINAL_PROMPT=0 timeout 60s git -C kore-plugins -c http.sslVerify=false -c http.curloptResolve=gitea.iouf.cn:443:106.119.160.250 push origin main
```

- push exit code: `0`
- stderr (non-fatal credential-store lock warning): `fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统`
- push result: `To https://gitea.iouf.cn/kore-pl/kore-plugins.git` / `01dc8bc..a59e76c  main -> main`

rev-list: `git -C kore-plugins rev-list --left-right --count origin/main...HEAD`

```
0	0
```

- rev-list exit code: `0`

## Verdict

Both pushes exited `0`; both rev-list checks returned `0 0` (exit `0`). Completion criterion met.
