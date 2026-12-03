package httpapi

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// 站点迁移：内核侧只保留**特权只读宿主适配层**。
//
// 职责边界（P2 架构）：
//   - 内核会探测本机有哪些面板、它们的站点配置目录在哪、列目录、按上限读文件原文；
//   - nginx 语法解析、字段归一化、「能不能搬过来」的判定全部由 site 插件完成
//     （见 site.import.scan / site.import.finalize）。
//
// 为什么内核保留这部分：插件以 kore-<id> 低权身份运行，读不到 /www/server/panel
// 与 /opt/1panel 这类宿主 root 目录。让内核只做受控只读拒绝扩面，比新增「任意文件读」
// 的 root-action 安全得多（ADR-0073 的受控写同思路）。

const (
	// siteImportMaxFiles 是单次扫描的文件上限（防止指向 / 之类的大目录把内核拖住）。
	siteImportMaxFiles = 240
	// siteImportMaxFileBytes 是单个 conf 的读取上限；正常 vhost 远小于此。
	siteImportMaxFileBytes = 1 << 20
	// siteImportMaxDepth 是递归搜索 .conf 的目录深度上限。
	siteImportMaxDepth = 5
	// siteImportMaxPayloadBytes 是单次传给插件的原文总量上限（帧上限 8 MiB 留足余量）。
	siteImportMaxPayloadBytes = 4 << 20
)

// siteImportPanelDef 是一个源面板的目录定义。
type siteImportPanelDef struct {
	ID       string
	Label    string
	Root     string
	ConfDirs []string // 相对 Root 的候选目录，按优先顺序探测
	Note     string   // 未检测到时的提示（说清装在哪）
}

// siteImportPanels 是支持的源面板清单。只认"可只读解析的配置文件"，
// 不认 SQLite（宝塔 / 1Panel 的站点元数据在 SQLite 里，读它要 sqlite 依赖，G-02 禁止）。
var siteImportPanels = []siteImportPanelDef{
	{
		ID: "bt", Label: "宝塔面板", Root: "/www/server/panel",
		ConfDirs: []string{"vhost/nginx", "vhost/nginx/conf.d", "vhost"},
		Note:     "宝塔的站点配置在 /www/server/panel/vhost/nginx/*.conf，本机没有这个目录说明未装宝塔或装在自定义位置",
	},
	{
		ID: "1panel", Label: "1Panel", Root: "/opt/1panel",
		ConfDirs: []string{
			"apps/openresty/openresty/conf/conf.d",
			"apps/openresty/conf/conf.d",
			"www/sites",
			"apps",
		},
		Note: "1Panel 的站点配置在 /opt/1panel/apps/openresty/openresty/conf/conf.d/*.conf，本机没有这个目录说明未装 1Panel 或装在自定义位置",
	},
}

// resolvePanelConfDir 返回第一个存在的配置目录（相对 root 的候选顺序）。
func resolvePanelConfDir(root string, def siteImportPanelDef) string {
	for _, rel := range def.ConfDirs {
		dir := filepath.Join(root, filepath.FromSlash(rel))
		info, err := os.Stat(dir)
		if err == nil && info.IsDir() {
			return dir
		}
	}
	return ""
}

// detectSiteImportSources 探测本机（或给定根目录下）有哪些源面板可用。
func detectSiteImportSources(root string) []siteImportSource {
	out := make([]siteImportSource, 0, len(siteImportPanels))
	for _, def := range siteImportPanels {
		base := root
		if base == "" {
			base = def.Root
		}
		dir := resolvePanelConfDir(base, def)
		src := siteImportSource{
			Panel: def.ID, Label: def.Label, Root: base,
			Available: dir != "", ConfDir: dir, Note: def.Note,
		}
		if dir != "" {
			src.Note = "已找到站点配置目录，可直接扫描"
		}
		out = append(out, src)
	}
	return out
}

// siteImportConfFile 是一个待解析的 conf 文件（绝对路径）。
type siteImportConfFile struct {
	Path string
}

// findSiteImportConfFiles 在 dir 下递归收集 *.conf；返回"目录不存在"与"超限"两类提示。
func findSiteImportConfFiles(ctx context.Context, dir string) (files []siteImportConfFile, note string) {
	baseDepth := strings.Count(filepath.Clean(dir), string(filepath.Separator))
	truncated := false
	_ = filepath.WalkDir(dir, func(path string, d os.DirEntry, err error) error {
		if err != nil || ctx.Err() != nil {
			return nil
		}
		if d.IsDir() {
			depth := strings.Count(filepath.Clean(path), string(filepath.Separator)) - baseDepth
			if depth > siteImportMaxDepth {
				return filepath.SkipDir
			}
			return nil
		}
		if !strings.HasSuffix(strings.ToLower(d.Name()), ".conf") {
			return nil
		}
		if len(files) >= siteImportMaxFiles {
			truncated = true
			return filepath.SkipAll
		}
		files = append(files, siteImportConfFile{Path: path})
		return nil
	})
	sort.Slice(files, func(i, j int) bool { return files[i].Path < files[j].Path })
	if truncated {
		note = fmt.Sprintf("配置文件超过 %d 个，本次只解析前 %d 个；请缩小到具体站点目录后再扫一次", siteImportMaxFiles, siteImportMaxFiles)
	}
	return files, note
}
