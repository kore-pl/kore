// verify-package 子命令：对插件包做「安装期同源校验」，不需要启动 serve。
//
// 为什么需要它：2026-12-07 的端到端验证发现，`service` 的两个已发布版本因为
// info.json 的 requires_root 与 root_actions 错配，**从商店安装必然失败**；
// 而当时 21 段门禁、索引验签、27 条下载链接全绿——没有任何一处真的执行过
// 安装期校验。本子命令把内核安装时用的同一套 registry.Parse 暴露成离线可跑的检查，
// 让「包能不能装上」在发版前就能验证，而不是等用户点安装才报错。
//
// 用法：
//
//	kored verify-package <包路径.tar.gz> [<包路径.tar.gz> ...]
//	kored verify-package --index <索引目录>     # 校验索引里全部插件（下载后逐个验）
//
// 退出码：0 全部通过 / 2 校验失败（含校验不过的包清单）。
package main

import (
	"archive/tar"
	"compress/gzip"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/pengtang1024/kore/internal/core/registry"
)

// verifyOne 从插件包中取出 info.json 并走内核同源校验。
func verifyOne(packagePath string) (string, error) {
	f, err := os.Open(packagePath)
	if err != nil {
		return "", fmt.Errorf("打开失败: %w", err)
	}
	defer func() { _ = f.Close() }()

	gz, err := gzip.NewReader(f)
	if err != nil {
		return "", fmt.Errorf("不是 gzip 包: %w", err)
	}
	defer func() { _ = gz.Close() }()

	tr := tar.NewReader(gz)
	for {
		hdr, err := tr.Next()
		if err == io.EOF {
			return "", fmt.Errorf("包内没有 info.json")
		}
		if err != nil {
			return "", fmt.Errorf("读取 tar 失败: %w", err)
		}
		name := strings.TrimPrefix(hdr.Name, "./")
		if name != "info.json" {
			continue
		}
		data, err := io.ReadAll(io.LimitReader(tr, 1<<20))
		if err != nil {
			return "", fmt.Errorf("读取 info.json 失败: %w", err)
		}
		m, err := registry.Parse(data)
		if err != nil {
			return "", err
		}
		return fmt.Sprintf("%s %s", m.ID, m.Version), nil
	}
}

// runVerifyPackage 实现 verify-package 子命令。
func runVerifyPackage(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 || args[0] == "-h" || args[0] == "--help" {
		fmt.Fprintln(stderr, "用法: kored verify-package <包路径.tar.gz> [更多包...]")
		fmt.Fprintln(stderr, "逐包跑内核安装期的同一套 registry.Parse 校验（不需要启动 serve）。")
		if len(args) == 0 {
			return exitConfig
		}
		return exitOK
	}
	failed := 0
	for _, p := range args {
		id, err := verifyOne(p)
		if err != nil {
			failed++
			fmt.Fprintf(stdout, "[FAIL] %s: %v\n", p, err)
			continue
		}
		fmt.Fprintf(stdout, "[ OK ] %s: %s\n", p, id)
	}
	if failed > 0 {
		fmt.Fprintf(stderr, "verify-package: %d 个包未通过安装期校验\n", failed)
		return exitConfig
	}
	fmt.Fprintf(stdout, "verify-package: %d 个包全部通过安装期校验\n", len(args))
	return exitOK
}
