//go:build linux

package main

import (
	"os"
	"strconv"
	"syscall"
)

// closeInheritedFDs 关闭进程启动时从父进程继承来的、与 kore 无关的文件描述符。
//
// 为什么需要（G-03 fd≤64 硬红线）：Linux 上 execve 默认不清空 fd 表，只有
// 设置 CLOEXEC 的 fd 才会自动关闭。systemd / shell 拉起 kored 时 fd 表干净，
// 但被其它进程（如带常驻 socket / mmap 文件的图形化 harness、supervisor、
// 测试框架）作为子进程 spawn 时，会继承父进程几十个无关 fd
// （app.asar / Chromium shm / leveldb / D-Bus socket 等），导致
// `ls /proc/<pid>/fd | wc -l` 虚高到 79/82，误触 G-03 硬红线（实测 2026-11-28
// task-351 宝塔真机验收）。这不是 kored 自己打开的 fd，而是继承污染。
//
// 判据：只关 fd≥3 且**没有 FD_CLOEXEC** 的 fd。
//
// 为什么这个判据成立：execve 会关闭所有带 FD_CLOEXEC 的 fd，所以 main 时刻
// 仍存在的 fd 里，继承自父进程的必然没有 FD_CLOEXEC；反过来，Go runtime 自己
// 创建的 fd（netpoll 的 epoll/eventfd/管道、运行时内部文件等）一律带
// FD_CLOEXEC（runtime 用 EPOLL_CLOEXEC 等原子创建）。按 CLOEXEC 区分的是
// "谁创建的"，不是 fd 的类型——父进程继承来的 fd 也可能是 eventpoll，
// 按 anon_inode:[eventpoll] 之类白名单跳过会漏清真正的继承污染。
//
// 历史教训：旧实现无条件关闭全部 fd≥3，前提是"netpoll 在首次网络 I/O 才创建"。
// 该前提已被证伪：极小 GOGC / GOMEMLIMIT 会让 runtime 在 main 之前就多次 GC，
// startTheWorld 调 netpoll(0) 提前创建 epoll fd；它被关掉后，下一次 epollwait
// 报 EBADF/EINVAL，进程以 `fatal error: runtime: netpoll failed` 崩溃
// （证据见 kore/.agents/verify/v10-mem-ab-round23c.md）。
//
// 只关首次调用时已经存在的 fd；调用之后 Go runtime / 业务代码（net.Listen /
// bbolt / os.Open / UDS）新建的 fd 不受影响。幂等：重复调用无副作用。
//
// 返回被关闭的 fd 个数，便于日志与测试核对。
func closeInheritedFDs() int {
	entries, err := os.ReadDir("/proc/self/fd")
	if err != nil {
		// procfs 不可读：不阻断启动（非 Linux 文件系统等降级场景）。
		return 0
	}
	closed := 0
	for _, e := range entries {
		fd, err := strconv.Atoi(e.Name())
		if err != nil || fd < 3 {
			continue
		}
		if hasCloseOnExec(fd) {
			// runtime 自己创建的 fd：execve 语义下不可能是继承来的，保留。
			continue
		}
		if err := syscall.Close(fd); err == nil {
			closed++
		}
	}
	return closed
}

// hasCloseOnExec 报告 fd 是否设置了 FD_CLOEXEC。
//
// fcntl F_GETFD 失败（fd 已被关闭等）时返回 false，调用方按"未设置"处理并
// 尝试关闭——close 对已关闭的 fd 返回 EBADF，不会误伤。
func hasCloseOnExec(fd int) bool {
	flags, _, errno := syscall.Syscall(syscall.SYS_FCNTL, uintptr(fd), uintptr(syscall.F_GETFD), 0)
	if errno != 0 {
		return false
	}
	return flags&syscall.FD_CLOEXEC != 0
}

// countOpenFDs 返回当前进程 /proc/self/fd 下的 fd 数（自观测口径，供测试
// 与启动日志核对，生产判定仍以外部 ls /proc/<pid>/fd 为准）。procfs 不可读
// 时返回 -1。
func countOpenFDs() int {
	entries, err := os.ReadDir("/proc/self/fd")
	if err != nil {
		return -1
	}
	return len(entries)
}
