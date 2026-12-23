package config

import (
	"log/slog"

	"gopkg.in/yaml.v3"
)

// decodeLog 解析 log.* 与 log.rotate.*。
func (p *parser) decodeLog(n *yaml.Node, out *Log) error {
	m, err := p.mapping(n, "log", logKeys)
	if err != nil {
		return err
	}
	if v := m["level"]; v != nil {
		if out.Level, err = p.str(v, "log.level"); err != nil {
			return err
		}
	}
	if v := m["rotate"]; v != nil {
		return p.decodeRotate(v, &out.Rotate)
	}
	return nil
}

// decodeRotate 解析 log.rotate.*。
func (p *parser) decodeRotate(n *yaml.Node, out *Rotate) error {
	m, err := p.mapping(n, "log.rotate", rotateKeys)
	if err != nil {
		return err
	}
	if v := m["max_size_mb"]; v != nil {
		if out.MaxSizeMB, err = p.integer(v, "log.rotate.max_size_mb"); err != nil {
			return err
		}
	}
	if v := m["max_backups"]; v != nil {
		if out.MaxBackups, err = p.integer(v, "log.rotate.max_backups"); err != nil {
			return err
		}
	}
	return nil
}

// decodeResources 解析 resources.* 与 resources.defaults.*。
func (p *parser) decodeResources(n *yaml.Node, out *Resources) error {
	m, err := p.mapping(n, "resources", resourcesKeys)
	if err != nil {
		return err
	}
	if v := m["defaults"]; v != nil {
		if err := p.decodeDefaults(v, &out.Defaults); err != nil {
			return err
		}
	}
	if v := m["enforce"]; v != nil {
		if out.Enforce, err = p.boolean(v, "resources.enforce"); err != nil {
			return err
		}
	}
	if v := m["resident_max"]; v != nil {
		if out.ResidentMax, err = p.integer(v, "resources.resident_max"); err != nil {
			return err
		}
	}
	return nil
}

// decodeDefaults 解析 resources.defaults.*。
func (p *parser) decodeDefaults(n *yaml.Node, out *Defaults) error {
	m, err := p.mapping(n, "resources.defaults", defaultsKeys)
	if err != nil {
		return err
	}
	if v := m["memory_mb"]; v != nil {
		if out.MemoryMB, err = p.integer(v, "resources.defaults.memory_mb"); err != nil {
			return err
		}
	}
	if v := m["cpu_quota"]; v != nil {
		if out.CPUQuota, err = p.str(v, "resources.defaults.cpu_quota"); err != nil {
			return err
		}
	}
	if v := m["pids_max"]; v != nil {
		if out.PidsMax, err = p.integer(v, "resources.defaults.pids_max"); err != nil {
			return err
		}
	}
	return nil
}

// decodePlugins 解析 plugins.*。
//
// plugins.allow_unsigned 已随 ADR-0063 退役（包级签名退役，B1 收紧 CLI --sha256）。
// 该键仍保留在合法键集里，只为让旧配置不落「未知字段」；它不写入配置结构、不生效，
// 每次加载都发一条显式 WARN，避免再被当成可用开关。
func (p *parser) decodePlugins(n *yaml.Node, out *Plugins) error {
	m, err := p.mapping(n, "plugins", pluginsKeys)
	if err != nil {
		return err
	}
	if v := m["allow_unsigned"]; v != nil {
		p.warnings = append(p.warnings, Warning{
			Source:  p.source,
			Line:    p.lines["plugins.allow_unsigned"],
			Key:     "plugins.allow_unsigned",
			Message: "已退役（ADR-0063），不生效；请删除该键。包级签名已退役，篡改检测见已验签索引 sha256（商店）与显式 --sha256（CLI）",
		})
	}
	if v := m["autostart"]; v != nil {
		if out.Autostart, err = p.strings(v, "plugins.autostart"); err != nil {
			return err
		}
	}
	return nil
}

// decodePanel 解析 panel.*。
//
// panel.web_plugin_ids 是面板插件前端资产的显式允许列表（ADR-0081 Q2）：
// 只有列出的插件 id 才由内核在 /plugin-assets/<id>@<version>/ 下托管 web/ 资产。
func (p *parser) decodePanel(n *yaml.Node, out *Panel) error {
	m, err := p.mapping(n, "panel", panelKeys)
	if err != nil {
		return err
	}
	if v := m["web_plugin_ids"]; v != nil {
		if out.WebPluginIDs, err = p.strings(v, "panel.web_plugin_ids"); err != nil {
			return err
		}
	}
	// panel.default_entry（ADR-0081 S3）：只影响 GET / 的跳转，不删除主壳。
	if v := m["default_entry"]; v != nil {
		if out.DefaultEntry, err = p.str(v, "panel.default_entry"); err != nil {
			return err
		}
	}
	return nil
}

// decodeStore 解析 store.*。
//
// store.allow_unsigned 是索引级签名的显式审计开关（M2，pre-mortem S-01）：
// 仅当配置文件显式写 true 才生效，默认零值 false；每次启用写 WARN 审计。
func (p *parser) decodeStore(n *yaml.Node, out *Store) error {
	m, err := p.mapping(n, "store", storeKeys)
	if err != nil {
		return err
	}
	if v := m["allow_unsigned"]; v != nil {
		if out.AllowUnsigned, err = p.boolean(v, "store.allow_unsigned"); err != nil {
			return err
		}
		if out.AllowUnsigned {
			slog.Warn("审计：索引签名校验被显式放行（信任空窗，仅允许显式审计配置）",
				"source", p.source, "key", "store.allow_unsigned")
		}
	}
	return nil
}

// decodeBackup 解析 backup.*（ADR-0059 §3.5 / U6）。
// 只覆盖配置里显式出现的键；缺失键保留 Default() 的保守默认值。
func (p *parser) decodeBackup(n *yaml.Node, out *Backup) error {
	m, err := p.mapping(n, "backup", backupKeys)
	if err != nil {
		return err
	}
	if v := m["keep_count"]; v != nil {
		if out.KeepCount, err = p.integer(v, "backup.keep_count"); err != nil {
			return err
		}
	}
	if v := m["max_disk_bytes"]; v != nil {
		if out.MaxDiskBytes, err = p.integer64(v, "backup.max_disk_bytes"); err != nil {
			return err
		}
	}
	return nil
}

// decodeSecurity 解析 security.* 与 security.login_rate_limit.*。
func (p *parser) decodeSecurity(n *yaml.Node, out *Security) error {
	m, err := p.mapping(n, "security", securityKeys)
	if err != nil {
		return err
	}
	if v := m["login_rate_limit"]; v != nil {
		return p.decodeRateLimit(v, &out.LoginRateLimit)
	}
	return nil
}

// decodeRateLimit 解析 security.login_rate_limit.*。
func (p *parser) decodeRateLimit(n *yaml.Node, out *RateLimit) error {
	m, err := p.mapping(n, "security.login_rate_limit", rateKeys)
	if err != nil {
		return err
	}
	if v := m["attempts"]; v != nil {
		if out.Attempts, err = p.integer(v, "security.login_rate_limit.attempts"); err != nil {
			return err
		}
	}
	if v := m["window"]; v != nil {
		if out.Window, err = p.duration(v, "security.login_rate_limit.window"); err != nil {
			return err
		}
	}
	if v := m["lock"]; v != nil {
		if out.Lock, err = p.duration(v, "security.login_rate_limit.lock"); err != nil {
			return err
		}
	}
	return nil
}

// decodeAudit 解析 audit.*。
//
// audit.invoke_all 是调试开关（默认 false）：true 时 HTTP 层审计全部 invoke
// （含只读方法），false 时只审计需要 admin 能力的写/管理类方法，避免日志爆炸。
func (p *parser) decodeAudit(n *yaml.Node, out *Audit) error {
	m, err := p.mapping(n, "audit", auditKeys)
	if err != nil {
		return err
	}
	if v := m["invoke_all"]; v != nil {
		if out.InvokeAll, err = p.boolean(v, "audit.invoke_all"); err != nil {
			return err
		}
	}
	if v := m["retention"]; v != nil {
		if out.Retention, err = p.duration(v, "audit.retention"); err != nil {
			return err
		}
	}
	if v := m["clean_enabled"]; v != nil {
		if out.CleanEnabled, err = p.boolean(v, "audit.clean_enabled"); err != nil {
			return err
		}
	}
	if v := m["clean_interval"]; v != nil {
		if out.CleanInterval, err = p.duration(v, "audit.clean_interval"); err != nil {
			return err
		}
	}
	if v := m["clean_batch"]; v != nil {
		if out.CleanBatch, err = p.integer(v, "audit.clean_batch"); err != nil {
			return err
		}
	}
	if v := m["max_records"]; v != nil {
		if out.MaxRecords, err = p.integer(v, "audit.max_records"); err != nil {
			return err
		}
	}
	return nil
}

// decodeCertRenew 解析 cert_renew.*。
func (p *parser) decodeCertRenew(n *yaml.Node, out *CertRenew) error {
	m, err := p.mapping(n, "cert_renew", certRenewKeys)
	if err != nil {
		return err
	}
	if v := m["enabled"]; v != nil {
		if out.Enabled, err = p.boolean(v, "cert_renew.enabled"); err != nil {
			return err
		}
	}
	if v := m["interval"]; v != nil {
		if out.Interval, err = p.duration(v, "cert_renew.interval"); err != nil {
			return err
		}
	}
	return nil
}
