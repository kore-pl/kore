package installer

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"

	"github.com/pengtang1024/kore/internal/core/registry"
)

// installedManifest 是扫描已装插件时只需要的那几个字段。
type installedManifest struct {
	ID        string   `json:"id"`
	Conflicts []string `json:"conflicts"`
}

// checkConflicts 校验待装插件的 conflicts 与已装插件是否相交。
//
// 为什么需要它：`docs/PLUGIN-PROTOCOL.md` §3.1 与 §11 明文规定
// 「conflicts 与已装集合求交，有交集即拒绝安装并回 E_CONFLICT」，
// 但内核此前只在校验期检查该字段的 id 合法性，**安装路径从未真正检查**——
// 于是两个互相声明冲突的插件（如 db-mysql 与 db-postgres）可以被同时装上。
//
// 判定是双向的：
//  1. 待装包的 conflicts 命中已装 id；
//  2. 已装插件的 conflicts 命中待装 id（对称声明缺失时也能拦住）。
//
// 读的是磁盘上的 <pluginRoot>/<id>/current/info.json，而不是状态库：
// 状态库的安装记录不保存 conflicts（只存 depends_on），且这样还能覆盖
// 「目录在但记录缺失」的半装态。读不到某份已装清单时跳过它，不因单仓残缺阻断安装。
func (in *Installer) checkConflicts(manifest *registry.Manifest) error {
	if len(manifest.Conflicts) == 0 {
		// 待装包没声明冲突，仍要检查已装插件是否单方面声明了它（见方向 2）。
		return in.checkReverseConflicts(manifest.ID)
	}
	for _, other := range manifest.Conflicts {
		if other == manifest.ID {
			continue // 自己声明自己不是冲突，交给字段校验处理
		}
		if in.isInstalled(other) {
			return wrap(ErrConflict,
				"插件 %s 与已装的 %s 冲突（%s 的 conflicts 声明了 %s），请先卸载 %s 再安装",
				manifest.ID, other, manifest.ID, other, other)
		}
	}
	return in.checkReverseConflicts(manifest.ID)
}

// checkReverseConflicts 检查已装插件是否单方面把 target 声明为冲突。
func (in *Installer) checkReverseConflicts(target string) error {
	entries, err := os.ReadDir(in.pluginRoot)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil // 还没有任何已装插件
		}
		return nil // 列举失败不阻断安装：冲突检查是护栏，不该成为装不上的新原因
	}
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		id := entry.Name()
		if id == target || id == stagingDirName {
			continue
		}
		im, err := readInstalledManifest(filepath.Join(in.pluginRoot, id, "current", "info.json"))
		if err != nil {
			continue // 半装态/旧包残留：跳过
		}
		for _, c := range im.Conflicts {
			if c == target {
				return wrap(ErrConflict,
					"已装的 %s 声明与 %s 冲突，请先卸载 %s 再安装 %s",
					id, target, id, target)
			}
		}
	}
	return nil
}

// isInstalled 判断某插件是否已装（目录存在且能读到清单）。
func (in *Installer) isInstalled(id string) bool {
	_, err := readInstalledManifest(filepath.Join(in.pluginRoot, id, "current", "info.json"))
	return err == nil
}

// readInstalledManifest 读取已装插件 current 指向的 info.json（只取 id/conflicts）。
func readInstalledManifest(path string) (*installedManifest, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var im installedManifest
	if err := json.Unmarshal(data, &im); err != nil {
		return nil, err
	}
	return &im, nil
}
