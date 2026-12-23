package main

import (
	"io"
	"testing"
)

// TestParseServeFlagsNoWeb 验证 --no-web 默认关闭、显式传入才开启，
// 且不影响既有 --config / --state-dir 解析。
func TestParseServeFlagsNoWeb(t *testing.T) {
	tests := []struct {
		name string
		args []string
		want bool
	}{
		{name: "默认托管主壳", args: nil, want: false},
		{name: "显式 --no-web", args: []string{"--no-web"}, want: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			opts, err := parseServeFlags(tt.args, io.Discard)
			if err != nil {
				t.Fatalf("parseServeFlags(%v): %v", tt.args, err)
			}
			if opts.noWeb != tt.want {
				t.Fatalf("noWeb = %v，期望 %v", opts.noWeb, tt.want)
			}
		})
	}
}

// TestParseServeFlagsExisting 守住 --config / --state-dir 的既有语义不因新 flag 漂移。
func TestParseServeFlagsExisting(t *testing.T) {
	opts, err := parseServeFlags([]string{"--config", "/tmp/kore.yaml", "--state-dir", "/tmp/kore-state"}, io.Discard)
	if err != nil {
		t.Fatalf("parseServeFlags: %v", err)
	}
	if opts.config != "/tmp/kore.yaml" || opts.stateDir != "/tmp/kore-state" {
		t.Fatalf("config/stateDir = %q/%q", opts.config, opts.stateDir)
	}
}
